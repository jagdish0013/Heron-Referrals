import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { hasPermission, type UserRole } from '../../common/permissions.js';
import { Referral } from '../../database/models.js';
import type { EnqueuePdfExtractionFn } from '../../jobs/pdfExtractionQueue.js';
import { buildAuditActorFromRequest } from '../../middleware/apiKeyAuth.middleware.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';
import { getActivePresenceStore } from '../../realtime/presenceStore.js';
import type { ObjectStorageService } from '../../services/storage.service.js';
import {
  publicCreateReferralBodySchema,
  publicListReferralsQuerySchema,
  publicMarkSeenBodySchema,
} from '../publicApi/publicApi.schema.js';
import {
  getPublicReferralById,
  listPublicReferrals,
  markPublicReferralSeen,
} from '../publicApi/publicApi.service.js';
import {
  createReferralTriageNote,
  listReferralTriageNotes,
} from '../triage/triageNotes.service.js';

import {
  listReferralsQuerySchema,
  markSeenBodySchema,
  type BookAppointmentInput,
  type CreateAndLinkPatientInput,
  type CreateTriageNoteInput,
  type LinkPatientInput,
  type MarkSeenInput,
  type PatchReferralInput,
  type ReassignTriageInput,
  type SubmitForTriageInput,
  type TriageDecisionInput,
  type UpdateExtractedDataInput,
} from './referral.schema.js';
import {
  assertClinicianReferralEligibility,
  confirmSuggestedPatient,
  createAndLinkPatient,
  getOrganisationReferralDetail,
  getReferralPatientMatch,
  getReferralPdfFile,
  getReferralProcessingStatus,
  listOrganisationAssignees,
  listOrganisationReferrals,
  patchReferralDetails,
  selectExistingPatient,
  updateReferralExtractedData,
  uploadReferralPdf,
} from './referral.service.js';
import {
  bookReferralAppointment,
  getReferralTriageDetails,
  listReferralBookings,
  listReferralWorkflowHistory,
  markReferralSeen,
  reassignTriage,
  recordTriageDecision,
  submitReferralForTriage,
} from './workflow.service.js';

export interface ReferralControllerDeps {
  storageService: ObjectStorageService;
  enqueueExtraction: EnqueuePdfExtractionFn;
}

function getActorContext(req: Request): { userId: number; role: UserRole } {
  if (!req.auth) {
    throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
  }
  return { userId: req.auth.userId, role: req.auth.role };
}

export function createReferralControllers(deps: ReferralControllerDeps) {
  return {
    uploadReferral: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (req.apiKeyAuth) {
          if (req.apiKeyAuth.permission !== 'READ_WRITE') {
            next(new AppError('API key lacks READ_WRITE permission', 403, 'FORBIDDEN'));
            return;
          }
          if (!req.file) {
            next(new AppError('A PDF file is required under field "file"', 400, 'FILE_REQUIRED'));
            return;
          }
          const parsedBody = publicCreateReferralBodySchema.safeParse(req.body ?? {});
          if (!parsedBody.success) {
            next(new AppError('Invalid externalReference value', 422, 'VALIDATION_ERROR'));
            return;
          }
          const result = await uploadReferralPdf({
            organisationId: req.apiKeyAuth.organisationId,
            actorApiKeyId: req.apiKeyAuth.apiKeyId,
            actor: buildAuditActorFromRequest(req),
            fileBuffer: req.file.buffer,
            originalFilename: req.file.originalname,
            mimeType: req.file.mimetype,
            idempotencyKey: req.header('Idempotency-Key'),
            externalReference: parsedBody.data.externalReference,
            isPublicApi: true,
            storageService: deps.storageService,
            enqueueExtraction: deps.enqueueExtraction,
          });
          res.status(result.deduplicated ? 200 : 201).json(result.referral);
          return;
        }

        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        if (
          (actor.role !== 'ADMIN' && actor.role !== 'COORDINATOR') ||
          !hasPermission(actor.role, 'REFERRALS_INTAKE_MANAGE')
        ) {
          next(new AppError('Insufficient role permissions', 403, 'FORBIDDEN'));
          return;
        }

        if (!req.file) {
          next(new AppError('A PDF file is required under field "file"', 400, 'FILE_REQUIRED'));
          return;
        }

        const result = await uploadReferralPdf({
          organisationId,
          actorUserId: actor.userId,
          actor: buildAuditActorFromRequest(req),
          fileBuffer: req.file.buffer,
          originalFilename: req.file.originalname,
          mimeType: req.file.mimetype,
          idempotencyKey: req.header('Idempotency-Key'),
          storageService: deps.storageService,
          enqueueExtraction: deps.enqueueExtraction,
        });

        res.status(result.deduplicated ? 200 : 201).json(result.referral);
      } catch (error) {
        next(error);
      }
    },

    listReferrals: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (req.apiKeyAuth) {
          const parsed = publicListReferralsQuerySchema.safeParse(req.query);
          if (!parsed.success) {
            const msg = parsed.error.issues.map((i) => i.message).join('; ');
            next(new AppError(`Validation failed: ${msg}`, 400, 'VALIDATION_ERROR'));
            return;
          }
          const result = await listPublicReferrals(req.apiKeyAuth.organisationId, parsed.data);
          res.status(200).json(result);
          return;
        }

        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        if (!hasPermission(actor.role, 'REFERRALS_VIEW')) {
          next(new AppError('Insufficient role permissions', 403, 'FORBIDDEN'));
          return;
        }
        const parsedQuery = listReferralsQuerySchema.safeParse(req.query);
        if (!parsedQuery.success) {
          const msg = parsedQuery.error.issues.map((i) => i.message).join('; ');
          next(new AppError(`Validation failed: ${msg}`, 400, 'VALIDATION_ERROR'));
          return;
        }
        const result = await listOrganisationReferrals(organisationId, parsedQuery.data, actor);
        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    },

    listAssignees: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const assignees = await listOrganisationAssignees(organisationId);
        res.status(200).json({ data: assignees });
      } catch (error) {
        next(error);
      }
    },

    getPresence: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');

        const referral = await Referral.findOne({
          where: { id: referralId, organisationId },
          attributes: ['id'],
        });
        if (!referral) {
          next(new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND'));
          return;
        }

        await assertClinicianReferralEligibility(
          organisationId,
          referralId,
          actor.userId,
          actor.role,
        );
        const viewers = await getActivePresenceStore().listViewers(organisationId, referralId);
        res.status(200).json({ viewers });
      } catch (error) {
        next(error);
      }
    },

    patchReferral: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const input = req.body as PatchReferralInput;
        const referral = await patchReferralDetails(
          organisationId,
          actor.userId,
          referralId,
          input,
        );
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    getReferral: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        if (req.apiKeyAuth) {
          const referral = await getPublicReferralById(req.apiKeyAuth.organisationId, referralId);
          res.status(200).json({ referral });
          return;
        }

        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referral = await getOrganisationReferralDetail(organisationId, referralId, actor);
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    getReferralLetter: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const { buffer, filename } = await getReferralPdfFile(
          organisationId,
          referralId,
          deps.storageService,
          actor,
        );

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${filename.replace(/"/g, '')}"`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.status(200).send(buffer);
      } catch (error) {
        next(error);
      }
    },

    getProcessingStatus: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const status = await getReferralProcessingStatus(organisationId, referralId);
        res.status(200).json(status);
      } catch (error) {
        next(error);
      }
    },

    updateExtractedData: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const input = req.body as UpdateExtractedDataInput;
        const referral = await updateReferralExtractedData(
          organisationId,
          actor.userId,
          referralId,
          input,
        );
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    getPatientMatch: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const match = await getReferralPatientMatch(organisationId, referralId);
        res.status(200).json(match);
      } catch (error) {
        next(error);
      }
    },

    confirmPatient: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const { patientId, expectedVersion } = req.body as LinkPatientInput;
        const referral = await confirmSuggestedPatient(
          organisationId,
          actor.userId,
          referralId,
          patientId,
          expectedVersion,
        );
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    selectPatient: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const { patientId, expectedVersion } = req.body as LinkPatientInput;
        const referral = await selectExistingPatient(
          organisationId,
          actor.userId,
          referralId,
          patientId,
          expectedVersion,
        );
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    createPatientForReferral: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const input = req.body as CreateAndLinkPatientInput;
        const result = await createAndLinkPatient(organisationId, actor.userId, referralId, input);
        res.status(201).json(result);
      } catch (error) {
        next(error);
      }
    },

    submitForTriage: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const body = req.body as SubmitForTriageInput | undefined;
        const referral = await submitReferralForTriage(
          organisationId,
          actor.userId,
          referralId,
          body?.expectedVersion,
        );
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    getTriageDetails: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const triage = await getReferralTriageDetails(
          organisationId,
          actor.userId,
          actor.role,
          referralId,
        );
        res.status(200).json(triage);
      } catch (error) {
        next(error);
      }
    },

    submitTriageDecision: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const input = req.body as TriageDecisionInput;
        const triage = await recordTriageDecision(
          organisationId,
          actor.userId,
          actor.role,
          referralId,
          input,
        );
        res.status(200).json(triage);
      } catch (error) {
        next(error);
      }
    },

    reassignTriage: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const input = req.body as ReassignTriageInput;
        const triage = await reassignTriage(organisationId, actor.userId, referralId, input);
        res.status(200).json(triage);
      } catch (error) {
        next(error);
      }
    },

    listTriageNotes: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const notes = await listReferralTriageNotes(
          organisationId,
          actor.userId,
          actor.role,
          referralId,
          buildAuditActorFromRequest(req),
        );
        res.status(200).json({ data: notes });
      } catch (error) {
        next(error);
      }
    },

    createTriageNote: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const { content } = req.body as CreateTriageNoteInput;
        const note = await createReferralTriageNote(
          organisationId,
          actor.userId,
          actor.role,
          referralId,
          content,
          buildAuditActorFromRequest(req),
        );
        res.status(201).json({ note });
      } catch (error) {
        next(error);
      }
    },

    bookAppointment: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const input = req.body as BookAppointmentInput;
        const referral = await bookReferralAppointment(
          organisationId,
          actor.userId,
          referralId,
          input,
        );
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    listBookings: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const bookings = await listReferralBookings(
          organisationId,
          actor.userId,
          actor.role,
          referralId,
        );
        res.status(200).json({ data: bookings });
      } catch (error) {
        next(error);
      }
    },

    markSeen: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        if (req.apiKeyAuth) {
          if (req.apiKeyAuth.permission !== 'READ_WRITE') {
            next(new AppError('API key lacks READ_WRITE permission', 403, 'FORBIDDEN'));
            return;
          }
          const parsedBody = publicMarkSeenBodySchema.safeParse(req.body);
          if (!parsedBody.success) {
            const msg = parsedBody.error.issues.map((i) => i.message).join('; ');
            next(new AppError(`Validation failed: ${msg}`, 422, 'VALIDATION_ERROR'));
            return;
          }
          const referral = await markPublicReferralSeen(
            req.apiKeyAuth.organisationId,
            req.apiKeyAuth.apiKeyId,
            buildAuditActorFromRequest(req),
            referralId,
            parsedBody.data,
          );
          res.status(200).json({ referral });
          return;
        }

        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        if (
          (actor.role !== 'ADMIN' && actor.role !== 'CLINICIAN') ||
          !hasPermission(actor.role, 'REFERRALS_MARK_SEEN')
        ) {
          next(new AppError('Insufficient role permissions', 403, 'FORBIDDEN'));
          return;
        }
        const parsedBody = markSeenBodySchema.safeParse(req.body);
        if (!parsedBody.success) {
          const msg = parsedBody.error.issues.map((i) => i.message).join('; ');
          next(new AppError(`Validation failed: ${msg}`, 400, 'VALIDATION_ERROR'));
          return;
        }
        const input: MarkSeenInput = parsedBody.data;
        const referral = await markReferralSeen(organisationId, actor.userId, referralId, input);
        res.status(200).json({ referral });
      } catch (error) {
        next(error);
      }
    },

    listHistory: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        const actor = getActorContext(req);
        const referralId = parseSafeDbInteger(req.params.id, 'referralId');
        const history = await listReferralWorkflowHistory(
          organisationId,
          actor.userId,
          actor.role,
          referralId,
        );
        res.status(200).json({ data: history });
      } catch (error) {
        next(error);
      }
    },
  };
}
