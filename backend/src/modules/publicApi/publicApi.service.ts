import { Op, type WhereOptions } from 'sequelize';

import { AppError } from '../../common/errors.js';
import { decodeKeysetCursor, encodeKeysetCursor } from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import { Patient, Referral, ReferralWorkflowHistory } from '../../database/models.js';
import { emitRealtimeReferralEvent } from '../../realtime/realtimeEmitter.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';
import { applyVersionedReferralUpdate } from '../referrals/referral.service.js';
import type { ProcessingStatus, ReferralState } from '../referrals/referral.types.js';
import {
  dispatchQueuedWebhookDeliveries,
  recordWebhookEventOutbox,
} from '../webhooks/webhook.service.js';

import type { PublicListReferralsQuery, PublicMarkSeenBody } from './publicApi.schema.js';

export interface PublicPatientSummaryDto {
  id: number;
  fullName: string;
  dateOfBirth: string;
  mrn: string | null;
}

export interface PublicReferralDto {
  id: number;
  referenceNumber: string;
  externalReference: string | null;
  status: ReferralState;
  processingStatus: ProcessingStatus;
  urgency: string | null;
  specialty: string | null;
  referringPractice: string | null;
  referringDoctor: string | null;
  receivedAt: string;
  urgentDeadlineAt: string | null;
  bookingStatus: string | null;
  appointmentAt: string | null;
  appointmentReference: string | null;
  bookedAt: string | null;
  bookedLate: boolean | null;
  seenAt: string | null;
  seenByDeadline: boolean | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  patient: PublicPatientSummaryDto | null;
}

export interface PublicPaginatedReferralsResult {
  data: PublicReferralDto[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export function toPublicReferralDto(referral: Referral): PublicReferralDto {
  return {
    id: referral.id,
    referenceNumber: referral.referenceNumber,
    externalReference: referral.externalReference,
    status: referral.state,
    processingStatus: referral.processingStatus,
    urgency: referral.urgency,
    specialty: referral.specialty,
    referringPractice: referral.referringPractice,
    referringDoctor: referral.referringDoctor,
    receivedAt: referral.receivedAt.toISOString(),
    urgentDeadlineAt: referral.urgentDeadlineAt ? referral.urgentDeadlineAt.toISOString() : null,
    bookingStatus: referral.bookingStatus,
    appointmentAt: referral.appointmentAt ? referral.appointmentAt.toISOString() : null,
    appointmentReference: referral.appointmentReference,
    bookedAt: referral.bookedAt ? referral.bookedAt.toISOString() : null,
    bookedLate: referral.bookedLate,
    seenAt: referral.seenAt ? referral.seenAt.toISOString() : null,
    seenByDeadline: referral.seenByDeadline,
    version: referral.version,
    createdAt: referral.createdAt.toISOString(),
    updatedAt: referral.updatedAt.toISOString(),
    patient: referral.patient
      ? {
          id: referral.patient.id,
          fullName: referral.patient.fullName,
          dateOfBirth: referral.patient.dateOfBirth,
          mrn: referral.patient.mrn,
        }
      : null,
  };
}

export async function listPublicReferrals(
  organisationId: number,
  query: PublicListReferralsQuery,
): Promise<PublicPaginatedReferralsResult> {
  const mode: 'changedSince' | 'default' = query.changedSince ? 'changedSince' : 'default';
  const andConditions: WhereOptions<Referral>[] = [{ organisationId }];

  if (query.status) {
    andConditions.push({ state: query.status });
  }

  if (query.changedSince) {
    andConditions.push({ updatedAt: { [Op.gte]: new Date(query.changedSince) } });
  }

  if (query.cursor) {
    const decoded = decodeKeysetCursor(query.cursor, mode);
    const cursorTime = new Date(decoded.timestamp);
    if (mode === 'changedSince') {
      andConditions.push({
        [Op.or]: [
          { updatedAt: { [Op.gt]: cursorTime } },
          { [Op.and]: [{ updatedAt: cursorTime }, { id: { [Op.gt]: decoded.id } }] },
        ],
      });
    } else {
      andConditions.push({
        [Op.or]: [
          { updatedAt: { [Op.lt]: cursorTime } },
          { [Op.and]: [{ updatedAt: cursorTime }, { id: { [Op.lt]: decoded.id } }] },
        ],
      });
    }
  }

  const sortDir = mode === 'changedSince' ? 'ASC' : 'DESC';
  const rows = await Referral.findAll({
    where: { [Op.and]: andConditions },
    include: [
      {
        model: Patient,
        as: 'patient',
        required: false,
        attributes: ['id', 'fullName', 'dateOfBirth', 'mrn'],
      },
    ],
    order: [
      ['updatedAt', sortDir],
      ['id', sortDir],
    ],
    limit: query.limit + 1,
  });

  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const tail = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && tail
      ? encodeKeysetCursor({
          timestamp: tail.updatedAt.toISOString(),
          id: tail.id,
          mode,
        })
      : null;

  return {
    data: pageRows.map(toPublicReferralDto),
    pagination: {
      limit: query.limit,
      hasMore,
      nextCursor,
    },
  };
}

export async function getPublicReferralById(
  organisationId: number,
  referralId: number,
): Promise<PublicReferralDto> {
  const referral = await Referral.findOne({
    where: { id: referralId, organisationId },
    include: [
      {
        model: Patient,
        as: 'patient',
        required: false,
        attributes: ['id', 'fullName', 'dateOfBirth', 'mrn'],
      },
    ],
  });

  if (!referral) {
    throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
  }

  return toPublicReferralDto(referral);
}

export async function markPublicReferralSeen(
  organisationId: number,
  apiKeyId: number,
  actor: AuditActorContext,
  referralId: number,
  input: PublicMarkSeenBody,
): Promise<PublicReferralDto> {
  const trimmedRef = input.appointmentReference.trim();
  let deliveryIds: number[] = [];
  let referenceNumber = '';
  let nextVersion = 1;
  const seenAt = new Date();

  await sequelize.transaction(async (transaction) => {
    const referral = await Referral.findOne({
      where: { id: referralId, organisationId },
      transaction,
    });

    if (!referral) {
      throw new AppError('Referral not found', 404, 'REFERRAL_NOT_FOUND');
    }

    if (referral.state !== 'BOOKED') {
      throw new AppError(
        `Referral must be BOOKED before marking as SEEN (current state: ${referral.state})`,
        409,
        'INVALID_STATE_TRANSITION',
      );
    }

    if (referral.appointmentReference && referral.appointmentReference.trim() !== trimmedRef) {
      throw new AppError(
        'Provided appointmentReference does not match the booked appointment reference',
        422,
        'INVALID_APPOINTMENT_REFERENCE',
      );
    }

    const seenByDeadline = referral.urgentDeadlineAt
      ? seenAt.getTime() <= referral.urgentDeadlineAt.getTime()
      : null;

    nextVersion = await applyVersionedReferralUpdate(
      referral,
      {
        state: 'SEEN',
        seenByApiKeyId: apiKeyId,
        seenAt,
        appointmentReference: trimmedRef,
        seenByDeadline,
        updatedByApiKeyId: apiKeyId,
      },
      input.expectedVersion,
      transaction,
    );

    referenceNumber = referral.referenceNumber;

    await ReferralWorkflowHistory.create(
      {
        referralId: referral.id,
        organisationId,
        previousState: 'BOOKED',
        newState: 'SEEN',
        actionType: 'MARKED_SEEN',
        actorUserId: null,
        actorApiKeyId: apiKeyId,
        comment: `Appointment reference: ${trimmedRef}`,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'REFERRAL',
        entityId: referral.id,
        action: 'MARKED_SEEN',
        beforeData: { state: 'BOOKED', seenAt: null },
        afterData: {
          state: 'SEEN',
          seenAt: seenAt.toISOString(),
          appointmentReference: trimmedRef,
          seenByDeadline,
          version: nextVersion,
        },
      },
      transaction,
    );

    deliveryIds = await recordWebhookEventOutbox(
      {
        organisationId,
        referralId: referral.id,
        referenceNumber: referral.referenceNumber,
        eventType: 'referral.status_changed',
        dedupeKey: `status:${String(referral.id)}:v:${String(nextVersion)}`,
        data: {
          previousStatus: 'BOOKED',
          status: 'SEEN',
          seenAt: seenAt.toISOString(),
          appointmentReference: trimmedRef,
          version: nextVersion,
        },
      },
      transaction,
    );
  });

  await dispatchQueuedWebhookDeliveries(deliveryIds);

  await emitRealtimeReferralEvent({
    eventType: 'referral.seen',
    organisationId,
    referralId,
    referenceNumber,
    state: 'SEEN',
    previousState: 'BOOKED',
    version: nextVersion,
    occurredAt: seenAt.toISOString(),
  });

  return getPublicReferralById(organisationId, referralId);
}
