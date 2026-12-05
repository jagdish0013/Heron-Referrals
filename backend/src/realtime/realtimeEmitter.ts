import { Op } from 'sequelize';

import { TriageAssignment, TriageDecision } from '../database/models.js';
import { logger } from '../utils/logger.js';

import type { RealtimeReferralEventPayload } from './realtime.types.js';

export function getOrgDashboardRoom(organisationId: number): string {
  return `org:${String(organisationId)}:dashboard`;
}

export function getOrgUserRoom(organisationId: number, userId: number): string {
  return `org:${String(organisationId)}:user:${String(userId)}`;
}

export function getOrgReferralRoom(organisationId: number, referralId: number): string {
  return `org:${String(organisationId)}:referral:${String(referralId)}`;
}

export type RealtimeBroadcastFn = (
  rooms: string[],
  payload: RealtimeReferralEventPayload,
) => Promise<void> | void;

let activeBroadcaster: RealtimeBroadcastFn | null = null;

export function setRealtimeBroadcaster(broadcaster: RealtimeBroadcastFn | null): void {
  activeBroadcaster = broadcaster;
}

async function resolveTargetRooms(payload: RealtimeReferralEventPayload): Promise<string[]> {
  const rooms = new Set<string>([
    getOrgDashboardRoom(payload.organisationId),
    getOrgReferralRoom(payload.organisationId, payload.referralId),
  ]);

  if (payload.assigneeUserIds && payload.assigneeUserIds.length > 0) {
    for (const userId of payload.assigneeUserIds) {
      rooms.add(getOrgUserRoom(payload.organisationId, userId));
    }
  }

  try {
    const [assignments, decisions] = await Promise.all([
      TriageAssignment.findAll({
        where: {
          organisationId: payload.organisationId,
          referralId: payload.referralId,
          status: { [Op.in]: ['PENDING', 'ACCEPTED', 'REJECTED', 'ON_HOLD'] },
        },
        attributes: ['userId'],
      }),
      TriageDecision.findAll({
        where: {
          organisationId: payload.organisationId,
          referralId: payload.referralId,
        },
        attributes: ['userId'],
      }),
    ]);

    for (const row of assignments) {
      rooms.add(getOrgUserRoom(payload.organisationId, row.userId));
    }
    for (const row of decisions) {
      rooms.add(getOrgUserRoom(payload.organisationId, row.userId));
    }
  } catch (error) {
    logger.warn(
      { err: error, referralId: payload.referralId },
      'Failed to resolve clinician rooms for realtime event',
    );
  }

  return Array.from(rooms);
}

export async function emitRealtimeReferralEvent(
  payload: RealtimeReferralEventPayload,
): Promise<void> {
  if (!activeBroadcaster) {
    return;
  }

  try {
    const rooms = await resolveTargetRooms(payload);
    await activeBroadcaster(rooms, payload);
  } catch (error) {
    logger.error(
      { err: error, eventType: payload.eventType, referralId: payload.referralId },
      'Failed to emit realtime referral event',
    );
  }
}
