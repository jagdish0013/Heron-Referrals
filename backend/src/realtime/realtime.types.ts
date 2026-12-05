import type { UserRole } from '../common/permissions.js';
import type { ReferralState } from '../modules/referrals/referral.types.js';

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

export interface SocketJoinAck {
  ok: boolean;
  error?: string;
  viewers?: PresenceViewer[];
}

export interface ServerToClientEvents {
  'referral:event': (payload: RealtimeReferralEventPayload) => void;
  'presence:updated': (payload: RealtimePresencePayload) => void;
}

export interface ClientToServerEvents {
  'referral:join': (referralId: number | string, ack?: (response: SocketJoinAck) => void) => void;
  'referral:leave': (referralId: number | string, ack?: () => void) => void;
  'referral:heartbeat': (referralId: number | string) => void;
}
