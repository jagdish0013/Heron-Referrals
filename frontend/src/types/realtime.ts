import type { UserRole } from './auth';
import type { ReferralState } from './referral';

export type RealtimeReferralEventName =
  | 'referral.created'
  | 'referral.updated'
  | 'referral.status_changed'
  | 'referral.assigned'
  | 'referral.reassigned'
  | 'referral.triage_decision'
  | 'referral.on_hold'
  | 'referral.rejected'
  | 'referral.booked'
  | 'referral.rebooked'
  | 'referral.seen';

export interface RealtimeReferralEventPayload {
  eventType: RealtimeReferralEventName;
  organisationId: number;
  referralId: number;
  referenceNumber?: string;
  state: ReferralState;
  previousState?: ReferralState | null;
  version: number;
  actorUserId?: number;
  assigneeUserIds?: number[];
  occurredAt: string;
}

export interface PresenceViewer {
  userId: number;
  fullName: string;
  role: UserRole;
  joinedAt: string;
}

export interface RealtimePresencePayload {
  referralId: number;
  viewers: PresenceViewer[];
}
