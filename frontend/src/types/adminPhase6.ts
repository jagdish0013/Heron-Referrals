export type ApiKeyPermission = 'READ_ONLY' | 'READ_WRITE';

export interface ApiKeyRecord {
  id: number;
  organisationId: number;
  name: string;
  keyPrefix: string;
  permission: ApiKeyPermission;
  createdByUserId: number;
  createdByName: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedByUserId: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface CreateApiKeyPayload {
  name: string;
  permission: ApiKeyPermission;
  expiresAt?: string;
}

export interface CreateApiKeyResponse {
  apiKey: ApiKeyRecord;
  plaintextKey: string;
}

export type WebhookEventType = 'referral.status_changed' | 'referral.triaged' | 'referral.booked';

export interface WebhookSubscriptionRecord {
  id: number;
  organisationId: number;
  name: string;
  targetUrl: string;
  events: WebhookEventType[];
  isEnabled: boolean;
  lastDeliveryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWebhookPayload {
  name: string;
  targetUrl: string;
  events: WebhookEventType[];
  isEnabled: boolean;
}

export interface UpdateWebhookPayload {
  name?: string;
  targetUrl?: string;
  events?: WebhookEventType[];
  isEnabled?: boolean;
}

export interface WebhookSecretResponse {
  webhook: WebhookSubscriptionRecord;
  signingSecret: string;
}

export interface WebhookDeliveryRecord {
  id: number;
  organisationId: number;
  webhookEventId: number;
  webhookSubscriptionId: number;
  subscriptionName: string | null;
  eventType: WebhookEventType | null;
  referralId: number | null;
  status: 'PENDING' | 'DELIVERED' | 'FAILED' | 'DEAD_LETTER';
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
  responseStatusCode: number | null;
  errorSummary: string | null;
  createdAt: string;
}

export type AuditActorType = 'USER' | 'API_KEY' | 'SYSTEM';
export type AuditEntityType =
  'REFERRAL' | 'PATIENT' | 'TRIAGE_RULE' | 'API_KEY' | 'WEBHOOK' | 'TRIAGE_NOTE';

export interface AuditLogRecord {
  id: number;
  organisationId: number;
  actorType: AuditActorType;
  actorUserId: number | null;
  actorUser: {
    id: number;
    fullName: string;
    email: string;
    role: string;
  } | null;
  actorApiKeyId: number | null;
  actorApiKey: {
    id: number;
    name: string;
    keyPrefix: string;
    permission: string;
  } | null;
  entityType: AuditEntityType;
  entityId: number;
  action: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditLogListResponse {
  data: AuditLogRecord[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export interface UrgentMonthlyReportRow {
  month: string;
  totalUrgentReferrals: number;
  seenByDeadlineCount: number;
  notSeenByDeadlineCount: number;
  awaitingSeenCount: number;
  bookedByDeadlineCount: number;
  bookedLateCount: number;
}

export interface UrgentReferralsReport {
  organisationTimezone: string;
  filters: { from: string | null; to: string | null };
  summary: {
    totalUrgentReferrals: number;
    seenByDeadlineCount: number;
    notSeenByDeadlineCount: number;
    awaitingSeenCount: number;
    bookedByDeadlineCount: number;
    bookedLateCount: number;
  };
  months: UrgentMonthlyReportRow[];
  metricLimitation: string;
}

export interface SpecialtyMonthlyReportRow {
  month: string;
  specialty: string;
  referralCount: number;
}

export interface ReferralsBySpecialtyReport {
  organisationTimezone: string;
  filters: { from: string | null; to: string | null };
  totalReferrals: number;
  rows: SpecialtyMonthlyReportRow[];
}

export interface AverageBookingTimeRow {
  specialty: string;
  bookedCount: number;
  averageDaysToBooked: number;
}

export interface AverageBookingTimeReport {
  organisationTimezone: string;
  filters: { from: string | null; to: string | null };
  totalBookedReferrals: number;
  overallAverageDaysToBooked: number;
  rows: AverageBookingTimeRow[];
  calculationMethod: string;
}

export interface ReportExportJobRecord {
  id: number;
  organisationId: number;
  requestedByUserId: number;
  exportType: 'REFERRALS';
  filters: {
    from?: string;
    to?: string;
    state?: string;
    specialty?: string;
    urgency?: string;
  };
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  recordCount: number | null;
  failureSummary: string | null;
  startedAt: string | null;
  completedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}
