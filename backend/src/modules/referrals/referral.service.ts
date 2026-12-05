import crypto from 'node:crypto';

import {
  Op,
  Sequelize,
  UniqueConstraintError,
  type InferAttributes,
  type Order,
  type Transaction,
  type WhereOptions,
} from 'sequelize';

import { AppError, ReferralVersionConflictError } from '../../common/errors.js';
import type { UserRole } from '../../common/permissions.js';
import { env } from '../../config/env.js';
import { sequelize } from '../../database/index.js';
import {
  Organisation,
  Patient,
  Referral,
  ReferralExtraction,
  ReferralWorkflowHistory,
  TriageAssignment,
  TriageDecision,
  User,
} from '../../database/models.js';
import type { EnqueuePdfExtractionFn } from '../../jobs/pdfExtractionQueue.js';
import { emitRealtimeReferralEvent } from '../../realtime/realtimeEmitter.js';
import { calculateBusinessDeadline } from '../../services/deadline.service.js';
import {
  defaultStorageService,
  type ObjectStorageService,
} from '../../services/storage.service.js';
import { logger } from '../../utils/logger.js';
import { validateUploadedPdf } from '../../utils/pdfValidation.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';
import { toPatientDto, type PatientDto } from '../patients/patient.dto.js';
import { createPatientRecord } from '../patients/patient.service.js';
import { evaluatePatientMatch } from '../patients/patientMatching.js';

import {
  toReferralDetailDto,
  toReferralListItemDto,
  type AssignedClinicianDto,
  type ReferralDetailDto,
  type ReferralListItemDto,
} from './referral.dto.js';
import type {
  CreateAndLinkPatientInput,
  ListReferralsQuery,
  PatchReferralInput,
  UpdateExtractedDataInput,
} from './referral.schema.js';
import type {
  ExtractedReferralFields,
  ManualCorrections,
  PatientMatchReason,
  PatientMatchStatus,
  ProcessingStatus,
  ReferralState,
} from './referral.types.js';

export interface UploadReferralResult {
  referral: {
    id: number;
    referenceNumber: string;
    externalReference: string | null;
    version: number;
    state: ReferralState;
    status: ReferralState;
    processingStatus: ProcessingStatus;
    receivedAt: string;
    originalFilename: string;
    fileSize: number;
  };
  deduplicated: boolean;
}

export interface PaginatedReferralsResult {
  data: ReferralListItemDto[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface ReferralProcessingStatusResult {
  id: number;
  state: ReferralState;
  processingStatus: ProcessingStatus;
  processingError: string | null;
  processingAttempts: number;
  processedAt: string | null;
}

export interface PatientMatchResponse {
  referralId: number;
  linkedPatient: PatientDto | null;
  matchStatus: PatientMatchStatus | null;
  matchReason: PatientMatchReason | null;
  suggestedPatients: PatientDto[];
}

export interface AssigneeFilterOptionDto {
  id: number;
  firstName: string;
  lastName: string;
  role: UserRole;
}

export interface UploadReferralParams {
  organisationId: number;
  actorUserId?: number;
  actorApiKeyId?: number;
  actor?: AuditActorContext;
  fileBuffer: Buffer;
  originalFilename: string;
  mimeType: string;
  idempotencyKey?: string;
  externalReference?: string;
  isPublicApi?: boolean;
  storageService?: ObjectStorageService;
  enqueueExtraction: EnqueuePdfExtractionFn;
}

function buildSafeFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? 'referral.pdf';
  const cleaned = base.replace(/[^\w.\- ]+/g, '_').trim();
  return (cleaned || 'referral.pdf').slice(0, 255);
}

function buildReferenceNumber(): string {
  return `REF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function findExistingUploadReferral(
  organisationId: number,
  externalReference: string | null,
  idempotencyKey: string | null,
): Promise<Referral | null> {
  if (externalReference) {
    const existingByExternal = await Referral.findOne({
      where: {
        organisationId,
        externalReference,
      },
    });
    if (existingByExternal) {
      return existingByExternal;
    }
  }

  if (idempotencyKey) {
    const existingByKey = await Referral.findOne({
      where: {
        organisationId,
        uploadIdempotencyKey: idempotencyKey,
      },
    });
    if (existingByKey) {
      return existingByKey;
    }
  }

  return null;
}

function buildUploadSummary(referral: Referral) {
  return {
    id: referral.id,
    referenceNumber: referral.referenceNumber,
    externalReference: referral.externalReference,
    version: referral.version,
    state: referral.state,
    status: referral.state,
    processingStatus: referral.processingStatus,
    receivedAt: referral.receivedAt.toISOString(),
    originalFilename: referral.originalFilename,
    fileSize: referral.fileSize,
  };
}

export async function applyVersionedReferralUpdate(
  referral: Referral,
  updates: Partial<InferAttributes<Referral>>,
  expectedVersion: number | undefined,
  transaction: Transaction,
): Promise<number> {
  if (expectedVersion !== undefined && referral.version !== expectedVersion) {
    throw new ReferralVersionConflictError(referral.version);
  }

  const targetVersion = expectedVersion ?? referral.version;
  const updatePayload: Partial<InferAttributes<Referral>> = {
    ...updates,
    version: targetVersion + 1,
  };

  const [affectedCount, updatedRows] = await Referral.update(updatePayload, {
    where: {
      id: referral.id,
      organisationId: referral.organisationId,
      version: targetVersion,
    },
    transaction,
    returning: true,
  });

  if (affectedCount === 0) {
    const latest = await Referral.findOne({
      where: { id: referral.id, organisationId: referral.organisationId },
      attributes: ['version'],
      transaction,
    });
    throw new ReferralVersionConflictError(latest?.version ?? targetVersion);
  }

  const nextVersion = updatedRows[0]?.version ?? targetVersion + 1;
  referral.setDataValue('version', nextVersion);
  return nextVersion;
}

export async function assertClinicianReferralEligibility(
  organisationId: number,
  referralId: number,
  userId: number,
  role: UserRole,
): Promise<void> {
  if (role !== 'CLINICIAN') {
    return;
  }

  const [assignmentCount, decisionCount] = await Promise.all([
    TriageAssignment.count({ where: { organisationId, referralId, userId } }),
    TriageDecision.count({ where: { organisationId, referralId, userId } }),
  ]);

  if (assignmentCount === 0 && decisionCount === 0) {
    throw new AppError(
      'You are not assigned or eligible to access this referral',
      403,
      'FORBIDDEN',
    );
  }
}

export async function loadAssignedCliniciansMap(
  organisationId: number,
  referrals: Referral[],
): Promise<Map<number, AssignedClinicianDto[]>> {
  const result = new Map<number, AssignedClinicianDto[]>();
  const activeReferrals = referrals.filter((r) => r.currentTriageCycle > 0);
  if (activeReferrals.length === 0) {
    return result;
  }

  const referralIds = activeReferrals.map((r) => r.id);
  const cycleByReferral = new Map(activeReferrals.map((r) => [r.id, r.currentTriageCycle]));

  const assignments = await TriageAssignment.findAll({
    where: {
      organisationId,
      referralId: { [Op.in]: referralIds },
      status: { [Op.in]: ['PENDING', 'ACCEPTED', 'REJECTED', 'ON_HOLD'] },
    },
    include: [
      {
        model: User,
        as: 'user',
        required: true,
        attributes: ['id', 'firstName', 'lastName', 'role'],
      },
    ],
    order: [['createdAt', 'ASC']],
  });

  for (const assignment of assignments) {
    if (cycleByReferral.get(assignment.referralId) !== assignment.triageCycle) {
      continue;
    }
    const existing = result.get(assignment.referralId) ?? [];
    if (!existing.some((item) => item.id === assignment.userId) && assignment.user) {
      existing.push({
        id: assignment.user.id,
        fullName: `${assignment.user.firstName} ${assignment.user.lastName}`.trim(),
        role: assignment.user.role,
        status: assignment.status,
      });
      result.set(assignment.referralId, existing);
    }
  }

  return result;
}

async function loadSuggestedPatients(
  organisationId: number,
  suggestedPatientIds: number[] | null,
): Promise<PatientDto[]> {
  if (!suggestedPatientIds || suggestedPatientIds.length === 0) {
    return [];
  }

  const patients = await Patient.findAll({
    where: {
      organisationId,
      id: { [Op.in]: suggestedPatientIds },
    },
  });

  const byId = new Map(patients.map((patient) => [patient.id, toPatientDto(patient)]));
  return suggestedPatientIds
    .map((id) => byId.get(id))
    .filter((patient): patient is PatientDto => patient !== undefined);
}

async function loadReferralWithRelations(
  organisationId: number,
  referralId: number,
): Promise<Referral> {
  const referral = await Referral.findOne({
    where: {
      id: referralId,
      organisationId,
    },
    include: [
      { model: Patient, as: 'patient', required: false },
      { model: ReferralExtraction, as: 'extraction', required: false },
    ],
  });

  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  return referral;
}

function buildEffectiveExtractedFields(
  extracted: ExtractedReferralFields,
  corrections: ManualCorrections,
): ExtractedReferralFields {
  return {
    ...extracted,
    patientName:
      corrections.patientName !== undefined
        ? {
            value: corrections.patientName,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.patientName,
    dateOfBirth:
      corrections.dateOfBirth !== undefined
        ? {
            value: corrections.dateOfBirth,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.dateOfBirth,
    mrn:
      corrections.mrn !== undefined
        ? corrections.mrn === null
          ? { value: null, confidence: 0, status: 'MISSING' }
          : { value: corrections.mrn, confidence: 0.98, status: 'EXTRACTED', sourceLabel: 'Manual' }
        : extracted.mrn,
    referringPractice:
      corrections.referringPractice !== undefined
        ? {
            value: corrections.referringPractice,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.referringPractice,
    referringDoctor:
      corrections.referringDoctor !== undefined
        ? {
            value: corrections.referringDoctor,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.referringDoctor,
    letterDate:
      corrections.letterDate !== undefined
        ? {
            value: corrections.letterDate,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.letterDate,
    urgency:
      corrections.urgency !== undefined
        ? {
            value: corrections.urgency,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.urgency,
    specialty:
      corrections.specialty !== undefined
        ? {
            value: corrections.specialty,
            confidence: 0.98,
            status: 'EXTRACTED',
            sourceLabel: 'Manual',
          }
        : extracted.specialty,
  };
}

function parseReceivedDateBound(value: string, bound: 'start' | 'end'): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T${bound === 'start' ? '00:00:00.000Z' : '23:59:59.999Z'}`);
  }
  return new Date(value);
}

function buildReferralListOrder(query: ListReferralsQuery): Order {
  const dir = query.sortOrder.toUpperCase() as 'ASC' | 'DESC';
  switch (query.sortBy) {
    case 'updatedAt':
      return [['updatedAt', dir]];
    case 'urgentDeadlineAt':
      return [[Sequelize.literal('"Referral"."urgent_deadline_at"'), `${dir} NULLS LAST`]];
    case 'patientName':
      return [
        [
          Sequelize.literal(
            'LOWER(COALESCE("patient"."full_name", "extraction"."manual_corrections"->>\'patientName\', "extraction"."extracted_fields"->\'patientName\'->>\'value\', \'\'))',
          ),
          dir,
        ],
      ];
    case 'urgency':
      return [[Sequelize.literal('COALESCE("Referral"."urgency", \'\')'), dir]];
    case 'state':
      return [['state', dir]];
    case 'receivedAt':
    default:
      return [['receivedAt', dir]];
  }
}

export async function uploadReferralPdf(
  params: UploadReferralParams,
): Promise<UploadReferralResult> {
  const storageService = params.storageService ?? defaultStorageService;
  const trimmedExternalRef = params.externalReference?.trim() || null;
  const trimmedIdempotencyKey = params.idempotencyKey?.trim() || trimmedExternalRef || null;

  if (params.isPublicApi) {
    const lowerMime = params.mimeType.toLowerCase();
    if (lowerMime !== 'application/pdf' && lowerMime !== 'application/x-pdf') {
      throw new AppError(
        'Only application/pdf uploads are supported',
        415,
        'UNSUPPORTED_MEDIA_TYPE',
      );
    }
    if (params.fileBuffer.length > env.MAX_PDF_UPLOAD_BYTES) {
      throw new AppError(
        `PDF file exceeds maximum allowed size of ${String(Math.round(env.MAX_PDF_UPLOAD_BYTES / (1024 * 1024)))} MB`,
        413,
        'FILE_TOO_LARGE',
      );
    }
    try {
      validateUploadedPdf(params.fileBuffer, env.MAX_PDF_UPLOAD_BYTES);
    } catch (error) {
      if (error instanceof AppError && error.code === 'INVALID_PDF') {
        throw new AppError(error.message, 422, 'INVALID_PDF');
      }
      throw error;
    }
  } else {
    validateUploadedPdf(params.fileBuffer, env.MAX_PDF_UPLOAD_BYTES);
  }

  const existingReferral = await findExistingUploadReferral(
    params.organisationId,
    trimmedExternalRef,
    trimmedIdempotencyKey,
  );
  if (existingReferral) {
    return {
      referral: buildUploadSummary(existingReferral),
      deduplicated: true,
    };
  }

  const referenceNumber = buildReferenceNumber();
  const objectKey = storageService.buildReferralPdfObjectKey(params.organisationId);
  const safeFilename = buildSafeFilename(params.originalFilename);
  const receivedAt = new Date();
  const auditActor: AuditActorContext =
    params.actor ??
    (params.actorApiKeyId
      ? { actorType: 'API_KEY', actorApiKeyId: params.actorApiKeyId }
      : { actorType: 'USER', actorUserId: params.actorUserId ?? null });

  await storageService.uploadPdf(objectKey, params.fileBuffer);

  let createdReferral: Referral;
  try {
    createdReferral = await sequelize.transaction(async (transaction) => {
      const created = await Referral.create(
        {
          organisationId: params.organisationId,
          referenceNumber,
          version: 1,
          patientId: null,
          uploadIdempotencyKey: trimmedIdempotencyKey,
          externalReference: trimmedExternalRef,
          pdfObjectKey: objectKey,
          originalFilename: safeFilename,
          fileSize: params.fileBuffer.length,
          mimeType: 'application/pdf',
          receivedAt,
          state: 'RECEIVED',
          processingStatus: 'PENDING',
          processingAttempts: 0,
          createdByUserId: params.actorUserId ?? null,
          updatedByUserId: params.actorUserId ?? null,
          createdByApiKeyId: params.actorApiKeyId ?? null,
          updatedByApiKeyId: params.actorApiKeyId ?? null,
        },
        { transaction },
      );

      await ReferralWorkflowHistory.create(
        {
          referralId: created.id,
          organisationId: params.organisationId,
          previousState: null,
          newState: 'RECEIVED',
          actionType: 'UPLOADED',
          actorUserId: params.actorUserId ?? null,
          actorApiKeyId: params.actorApiKeyId ?? null,
        },
        { transaction },
      );

      await recordAuditLog(
        {
          organisationId: params.organisationId,
          actor: auditActor,
          entityType: 'REFERRAL',
          entityId: created.id,
          action: 'CREATED',
          afterData: {
            referenceNumber: created.referenceNumber,
            externalReference: created.externalReference,
            state: created.state,
            originalFilename: created.originalFilename,
            fileSize: created.fileSize,
          },
        },
        transaction,
      );

      return created;
    });
  } catch (error) {
    await storageService.deleteObject(objectKey).catch((cleanupError: unknown) => {
      logger.error(
        { err: cleanupError, objectKey, organisationId: params.organisationId },
        'Failed to clean up orphaned PDF object',
      );
    });

    if (error instanceof UniqueConstraintError) {
      const existing = await findExistingUploadReferral(
        params.organisationId,
        trimmedExternalRef,
        trimmedIdempotencyKey,
      );
      if (existing) {
        return {
          referral: buildUploadSummary(existing),
          deduplicated: true,
        };
      }
    }
    throw error;
  }

  try {
    await params.enqueueExtraction({
      referralId: createdReferral.id,
      organisationId: params.organisationId,
    });
  } catch (queueError) {
    logger.error(
      { err: queueError, referralId: createdReferral.id, organisationId: params.organisationId },
      'Failed to queue PDF extraction job',
    );
    await createdReferral.update({
      processingStatus: 'FAILED',
      processingError: 'Unable to enqueue background PDF extraction job',
    });
  }

  await emitRealtimeReferralEvent({
    eventType: 'referral.created',
    organisationId: params.organisationId,
    referralId: createdReferral.id,
    referenceNumber: createdReferral.referenceNumber,
    state: createdReferral.state,
    previousState: null,
    version: createdReferral.version,
    actorUserId: params.actorUserId,
    occurredAt: createdReferral.receivedAt.toISOString(),
  });

  return {
    referral: buildUploadSummary(createdReferral),
    deduplicated: false,
  };
}

export async function listOrganisationReferrals(
  organisationId: number,
  query: ListReferralsQuery,
  actor?: { userId: number; role: UserRole },
): Promise<PaginatedReferralsResult> {
  const andConditions: WhereOptions<Referral>[] = [{ organisationId }];
  const replacements: Record<string, string | number> = { organisationId };

  if (actor && actor.role === 'CLINICIAN') {
    replacements.clinicianActorId = actor.userId;
    andConditions.push(
      Sequelize.literal(`(
        EXISTS (
          SELECT 1 FROM triage_assignments ta
          WHERE ta.referral_id = "Referral"."id"
            AND ta.organisation_id = :organisationId
            AND ta.user_id = :clinicianActorId
        )
        OR EXISTS (
          SELECT 1 FROM triage_decisions td
          WHERE td.referral_id = "Referral"."id"
            AND td.organisation_id = :organisationId
            AND td.user_id = :clinicianActorId
        )
      )`),
    );
  }

  if (query.state) {
    andConditions.push({ state: query.state });
  }

  if (query.processingStatus) {
    andConditions.push({ processingStatus: query.processingStatus });
  }

  if (query.specialty) {
    andConditions.push({ specialty: query.specialty });
  }

  if (query.urgency) {
    andConditions.push({ urgency: query.urgency });
  }

  if (query.referringPractice && query.referringPractice.length > 0) {
    andConditions.push({
      referringPractice: { [Op.iLike]: `%${query.referringPractice.trim()}%` },
    });
  }

  if (query.patientName && query.patientName.length > 0) {
    replacements.patientNamePattern = `%${query.patientName.trim()}%`;
    andConditions.push(
      Sequelize.literal(
        'COALESCE("patient"."full_name", "extraction"."manual_corrections"->>\'patientName\', "extraction"."extracted_fields"->\'patientName\'->>\'value\', \'\') ILIKE :patientNamePattern',
      ),
    );
  }

  if (query.mrn && query.mrn.length > 0) {
    replacements.mrnPattern = `%${query.mrn.trim()}%`;
    andConditions.push(
      Sequelize.literal(
        'COALESCE("patient"."mrn", "extraction"."manual_corrections"->>\'mrn\', "extraction"."extracted_fields"->\'mrn\'->>\'value\', \'\') ILIKE :mrnPattern',
      ),
    );
  }

  if (query.assignedClinicianId) {
    replacements.assignedClinicianId = query.assignedClinicianId;
    andConditions.push(
      Sequelize.literal(`EXISTS (
        SELECT 1 FROM triage_assignments ta
        WHERE ta.referral_id = "Referral"."id"
          AND ta.organisation_id = :organisationId
          AND ta.user_id = :assignedClinicianId
          AND ta.triage_cycle = "Referral"."current_triage_cycle"
          AND ta.status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'ON_HOLD')
      )`),
    );
  }

  if (query.receivedFrom && query.receivedTo) {
    andConditions.push({
      receivedAt: {
        [Op.gte]: parseReceivedDateBound(query.receivedFrom, 'start'),
        [Op.lte]: parseReceivedDateBound(query.receivedTo, 'end'),
      },
    });
  } else if (query.receivedFrom) {
    andConditions.push({
      receivedAt: { [Op.gte]: parseReceivedDateBound(query.receivedFrom, 'start') },
    });
  } else if (query.receivedTo) {
    andConditions.push({
      receivedAt: { [Op.lte]: parseReceivedDateBound(query.receivedTo, 'end') },
    });
  }

  if (query.overdueOnly === 'true') {
    andConditions.push({
      state: { [Op.in]: ['RECEIVED', 'AWAITING_TRIAGE', 'ON_HOLD', 'TRIAGED'] },
      bookedAt: null,
      urgentDeadlineAt: { [Op.lt]: new Date() },
    });
  }

  if (query.search && query.search.length > 0) {
    replacements.searchPattern = `%${query.search.trim()}%`;
    andConditions.push(
      Sequelize.literal(`(
        "Referral"."reference_number" ILIKE :searchPattern
        OR "Referral"."original_filename" ILIKE :searchPattern
        OR COALESCE("Referral"."referring_practice", '') ILIKE :searchPattern
        OR COALESCE("patient"."full_name", '') ILIKE :searchPattern
        OR COALESCE("patient"."mrn", '') ILIKE :searchPattern
        OR COALESCE("extraction"."manual_corrections"->>'patientName', "extraction"."extracted_fields"->'patientName'->>'value', '') ILIKE :searchPattern
        OR COALESCE("extraction"."manual_corrections"->>'mrn', "extraction"."extracted_fields"->'mrn'->>'value', '') ILIKE :searchPattern
      )`),
    );
  }

  const offset = (query.page - 1) * query.limit;
  const { rows, count } = await Referral.findAndCountAll({
    where: { [Op.and]: andConditions },
    include: [
      { model: Patient, as: 'patient', required: false },
      { model: ReferralExtraction, as: 'extraction', required: false },
    ],
    replacements,
    distinct: true,
    order: buildReferralListOrder(query),
    limit: query.limit,
    offset,
    subQuery: false,
  });

  const assigneesMap = await loadAssignedCliniciansMap(organisationId, rows);
  const totalPages = Math.max(1, Math.ceil(count / query.limit));

  return {
    data: rows.map((row) => toReferralListItemDto(row, assigneesMap.get(row.id) ?? [])),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: count,
      totalPages,
    },
  };
}

export async function listOrganisationAssignees(
  organisationId: number,
): Promise<AssigneeFilterOptionDto[]> {
  const users = await User.findAll({
    where: {
      organisationId,
      isActive: true,
      role: { [Op.in]: ['CLINICIAN', 'ADMIN'] },
    },
    attributes: ['id', 'firstName', 'lastName', 'role'],
    order: [
      ['firstName', 'ASC'],
      ['lastName', 'ASC'],
    ],
  });

  return users.map((u) => ({
    id: u.id,
    firstName: u.firstName,
    lastName: u.lastName,
    role: u.role,
  }));
}

export async function getOrganisationReferralDetail(
  organisationId: number,
  referralId: number,
  actor?: { userId: number; role: UserRole },
): Promise<ReferralDetailDto> {
  const referral = await loadReferralWithRelations(organisationId, referralId);
  if (actor) {
    await assertClinicianReferralEligibility(organisationId, referralId, actor.userId, actor.role);
  }
  const [suggestedPatients, assigneesMap] = await Promise.all([
    loadSuggestedPatients(organisationId, referral.suggestedPatientIds),
    loadAssignedCliniciansMap(organisationId, [referral]),
  ]);
  return toReferralDetailDto(referral, suggestedPatients, assigneesMap.get(referral.id) ?? []);
}

export async function getReferralProcessingStatus(
  organisationId: number,
  referralId: number,
): Promise<ReferralProcessingStatusResult> {
  const referral = await Referral.findOne({
    where: {
      id: referralId,
      organisationId,
    },
  });

  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  return {
    id: referral.id,
    state: referral.state,
    processingStatus: referral.processingStatus,
    processingError: referral.processingError,
    processingAttempts: referral.processingAttempts,
    processedAt: referral.processedAt ? referral.processedAt.toISOString() : null,
  };
}

export async function getReferralPdfFile(
  organisationId: number,
  referralId: number,
  storageService: ObjectStorageService = defaultStorageService,
  actor?: { userId: number; role: UserRole },
): Promise<{ buffer: Buffer; filename: string }> {
  const referral = await Referral.findOne({
    where: {
      id: referralId,
      organisationId,
    },
  });

  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  if (actor) {
    await assertClinicianReferralEligibility(organisationId, referralId, actor.userId, actor.role);
  }

  const buffer = await storageService.downloadPdf(referral.pdfObjectKey);
  return {
    buffer,
    filename: buildSafeFilename(referral.originalFilename),
  };
}

async function applyReferralFieldEdits(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  fieldUpdates: Omit<UpdateExtractedDataInput, 'expectedVersion'>,
  expectedVersion?: number,
): Promise<ReferralDetailDto> {
  let updatedState: ReferralState = 'RECEIVED';
  let updatedVersion = 1;
  let referenceNumber = '';

  await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: {
        id: referralId,
        organisationId,
      },
      include: [{ model: ReferralExtraction, as: 'extraction', required: false }],
      transaction,
    });

    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    if (referral.state !== 'RECEIVED' && referral.state !== 'ON_HOLD') {
      throw new AppError(
        `Cannot edit referral fields while referral is in ${referral.state} state`,
        409,
        'INVALID_STATE_TRANSITION',
      );
    }

    const emptyMissing = { value: null, confidence: 0, status: 'MISSING' as const };
    const baseExtracted: ExtractedReferralFields = referral.extraction?.extractedFields ?? {
      patientName: emptyMissing,
      dateOfBirth: emptyMissing,
      mrn: emptyMissing,
      referringPractice: emptyMissing,
      referringDoctor: emptyMissing,
      letterDate: emptyMissing,
      urgency: emptyMissing,
      specialty: emptyMissing,
    };

    const mergedCorrections: ManualCorrections = {
      ...(referral.extraction?.manualCorrections ?? {}),
      ...fieldUpdates,
    };

    const effectiveFields = buildEffectiveExtractedFields(baseExtracted, mergedCorrections);
    const effectiveUrgency = effectiveFields.urgency.value;
    let deadlineUpdates: Partial<InferAttributes<Referral>> = {};

    if (effectiveUrgency === 'Urgent') {
      const organisation = await Organisation.findByPk(organisationId, { transaction });
      if (organisation) {
        deadlineUpdates = {
          urgentDeadlineHours: organisation.urgentDeadlineHours,
          urgentDeadlineAt: calculateBusinessDeadline(
            referral.receivedAt,
            organisation.urgentDeadlineHours,
            organisation.timezone,
          ),
          urgentDeadlineTimezone: organisation.timezone,
        };
      }
    } else if (fieldUpdates.urgency !== undefined) {
      deadlineUpdates = {
        urgentDeadlineHours: null,
        urgentDeadlineAt: null,
        urgentDeadlineTimezone: null,
      };
    }

    const match =
      referral.patientId === null
        ? await evaluatePatientMatch(organisationId, effectiveFields)
        : null;

    updatedVersion = await applyVersionedReferralUpdate(
      referral,
      {
        urgency: effectiveFields.urgency.value,
        specialty: effectiveFields.specialty.value,
        referringPractice: effectiveFields.referringPractice.value,
        referringDoctor: effectiveFields.referringDoctor.value,
        updatedByUserId: actorUserId,
        ...deadlineUpdates,
        ...(match
          ? {
              patientMatchStatus: match.status,
              patientMatchReason: match.reason,
              suggestedPatientIds: match.suggestedPatientIds,
            }
          : {}),
      },
      expectedVersion,
      transaction,
    );

    const beforeData = {
      urgency: referral.urgency,
      specialty: referral.specialty,
      referringPractice: referral.referringPractice,
      referringDoctor: referral.referringDoctor,
    };

    const now = new Date();
    if (referral.extraction) {
      await referral.extraction.update(
        {
          manualCorrections: mergedCorrections,
          correctedByUserId: actorUserId,
          correctedAt: now,
        },
        { transaction },
      );
    } else {
      await ReferralExtraction.create(
        {
          referralId: referral.id,
          organisationId,
          rawTextLength: 0,
          extractedFields: baseExtracted,
          manualCorrections: mergedCorrections,
          correctedByUserId: actorUserId,
          correctedAt: now,
        },
        { transaction },
      );
    }

    updatedState = referral.state;
    referenceNumber = referral.referenceNumber;

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: 'UPDATED',
        beforeData,
        afterData: {
          urgency: effectiveFields.urgency.value,
          specialty: effectiveFields.specialty.value,
          referringPractice: effectiveFields.referringPractice.value,
          referringDoctor: effectiveFields.referringDoctor.value,
          version: updatedVersion,
        },
      },
      transaction,
    );
  });

  await emitRealtimeReferralEvent({
    eventType: 'referral.updated',
    organisationId,
    referralId,
    referenceNumber,
    state: updatedState,
    version: updatedVersion,
    actorUserId,
    occurredAt: new Date().toISOString(),
  });

  return getOrganisationReferralDetail(organisationId, referralId);
}

export async function updateReferralExtractedData(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  input: UpdateExtractedDataInput,
): Promise<ReferralDetailDto> {
  const { expectedVersion, ...fieldUpdates } = input;
  return applyReferralFieldEdits(
    organisationId,
    actorUserId,
    referralId,
    fieldUpdates,
    expectedVersion,
  );
}

export async function patchReferralDetails(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  input: PatchReferralInput,
): Promise<ReferralDetailDto> {
  const { expectedVersion, version, ...fieldUpdates } = input;
  return applyReferralFieldEdits(
    organisationId,
    actorUserId,
    referralId,
    fieldUpdates,
    expectedVersion ?? version,
  );
}

export async function getReferralPatientMatch(
  organisationId: number,
  referralId: number,
): Promise<PatientMatchResponse> {
  const referral = await loadReferralWithRelations(organisationId, referralId);
  const suggestedPatients = await loadSuggestedPatients(
    organisationId,
    referral.suggestedPatientIds,
  );

  return {
    referralId: referral.id,
    linkedPatient: referral.patient ? toPatientDto(referral.patient) : null,
    matchStatus: referral.patientMatchStatus,
    matchReason: referral.patientMatchReason,
    suggestedPatients,
  };
}

async function linkExistingPatientToReferral(params: {
  organisationId: number;
  actorUserId: number;
  referralId: number;
  patientId: number;
  expectedVersion?: number;
  requireSuggested: boolean;
}): Promise<ReferralDetailDto> {
  let updatedState: ReferralState = 'RECEIVED';
  let updatedVersion = 1;
  let referenceNumber = '';

  await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: { id: params.referralId, organisationId: params.organisationId },
      transaction,
    });
    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    if (params.requireSuggested) {
      const suggestedIds = referral.suggestedPatientIds ?? [];
      if (!suggestedIds.includes(params.patientId)) {
        throw new AppError(
          'Selected patient is not among the suggested matches for this referral',
          400,
          'INVALID_SUGGESTED_PATIENT',
        );
      }
    }

    const patient = await Patient.findOne({
      where: { id: params.patientId, organisationId: params.organisationId },
      transaction,
    });
    if (!patient) {
      throw new AppError('Patient not found', 404, 'PATIENT_NOT_FOUND');
    }

    const previousPatientId = referral.patientId;
    const matchUpdates: Partial<InferAttributes<Referral>> = params.requireSuggested
      ? {}
      : {
          patientMatchStatus: 'MATCH_FOUND',
          patientMatchReason: 'MANUAL_SELECTION',
          suggestedPatientIds: [patient.id],
        };

    updatedVersion = await applyVersionedReferralUpdate(
      referral,
      {
        patientId: patient.id,
        updatedByUserId: params.actorUserId,
        ...matchUpdates,
      },
      params.expectedVersion,
      transaction,
    );
    updatedState = referral.state;
    referenceNumber = referral.referenceNumber;

    await recordAuditLog(
      {
        organisationId: params.organisationId,
        actor: { actorType: 'USER', actorUserId: params.actorUserId },
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: params.requireSuggested ? 'PATIENT_CONFIRMED' : 'PATIENT_LINKED',
        beforeData: { patientId: previousPatientId },
        afterData: { patientId: patient.id, version: updatedVersion },
      },
      transaction,
    );
  });

  await emitRealtimeReferralEvent({
    eventType: 'referral.updated',
    organisationId: params.organisationId,
    referralId: params.referralId,
    referenceNumber,
    state: updatedState,
    version: updatedVersion,
    actorUserId: params.actorUserId,
    occurredAt: new Date().toISOString(),
  });

  return getOrganisationReferralDetail(params.organisationId, params.referralId);
}

export async function confirmSuggestedPatient(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  patientId: number,
  expectedVersion?: number,
): Promise<ReferralDetailDto> {
  return linkExistingPatientToReferral({
    organisationId,
    actorUserId,
    referralId,
    patientId,
    expectedVersion,
    requireSuggested: true,
  });
}

export async function selectExistingPatient(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  patientId: number,
  expectedVersion?: number,
): Promise<ReferralDetailDto> {
  return linkExistingPatientToReferral({
    organisationId,
    actorUserId,
    referralId,
    patientId,
    expectedVersion,
    requireSuggested: false,
  });
}

export async function createAndLinkPatient(
  organisationId: number,
  actorUserId: number,
  referralId: number,
  input: CreateAndLinkPatientInput,
): Promise<{ referral: ReferralDetailDto; patient: PatientDto }> {
  let updatedState: ReferralState = 'RECEIVED';
  let updatedVersion = 1;
  let referenceNumber = '';

  const createdPatient = await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: { id: referralId, organisationId },
      transaction,
    });
    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    const { expectedVersion, ...patientPayload } = input;
    const patient = await createPatientRecord(
      organisationId,
      actorUserId,
      patientPayload,
      transaction,
    );

    const previousPatientId = referral.patientId;
    updatedVersion = await applyVersionedReferralUpdate(
      referral,
      {
        patientId: patient.id,
        patientMatchStatus: 'MATCH_FOUND',
        patientMatchReason: 'CREATED_NEW',
        suggestedPatientIds: [patient.id],
        updatedByUserId: actorUserId,
      },
      expectedVersion,
      transaction,
    );
    updatedState = referral.state;
    referenceNumber = referral.referenceNumber;

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: 'PATIENT_CREATED_AND_LINKED',
        beforeData: { patientId: previousPatientId },
        afterData: { patientId: patient.id, version: updatedVersion },
      },
      transaction,
    );

    return patient;
  });

  await emitRealtimeReferralEvent({
    eventType: 'referral.updated',
    organisationId,
    referralId,
    referenceNumber,
    state: updatedState,
    version: updatedVersion,
    actorUserId,
    occurredAt: new Date().toISOString(),
  });

  const detail = await getOrganisationReferralDetail(organisationId, referralId);
  return {
    referral: detail,
    patient: toPatientDto(createdPatient),
  };
}
