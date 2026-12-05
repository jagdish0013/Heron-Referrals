import type {
  ApiKeyRecord,
  AuditActorType,
  AuditEntityType,
  AuditLogListResponse,
  AverageBookingTimeReport,
  CreateApiKeyPayload,
  CreateApiKeyResponse,
  CreateWebhookPayload,
  ReferralsBySpecialtyReport,
  ReportExportJobRecord,
  UpdateWebhookPayload,
  UrgentReferralsReport,
  WebhookDeliveryRecord,
  WebhookSecretResponse,
  WebhookSubscriptionRecord,
} from '../types/adminPhase6';

import { apiClient } from './client';

export async function listApiKeysRequest(): Promise<ApiKeyRecord[]> {
  const response = await apiClient.get<{ data: ApiKeyRecord[] }>('/api/admin/api-keys');
  return response.data.data;
}

export async function createApiKeyRequest(
  payload: CreateApiKeyPayload,
): Promise<CreateApiKeyResponse> {
  const response = await apiClient.post<CreateApiKeyResponse>('/api/admin/api-keys', payload);
  return response.data;
}

export async function revokeApiKeyRequest(apiKeyId: number): Promise<ApiKeyRecord> {
  const response = await apiClient.post<{ apiKey: ApiKeyRecord }>(
    `/api/admin/api-keys/${String(apiKeyId)}/revoke`,
  );
  return response.data.apiKey;
}

export async function listWebhooksRequest(): Promise<WebhookSubscriptionRecord[]> {
  const response = await apiClient.get<{ data: WebhookSubscriptionRecord[] }>(
    '/api/admin/webhooks',
  );
  return response.data.data;
}

export async function createWebhookRequest(
  payload: CreateWebhookPayload,
): Promise<WebhookSecretResponse> {
  const response = await apiClient.post<WebhookSecretResponse>('/api/admin/webhooks', payload);
  return response.data;
}

export async function updateWebhookRequest(
  webhookId: number,
  payload: UpdateWebhookPayload,
): Promise<WebhookSubscriptionRecord> {
  const response = await apiClient.patch<{ webhook: WebhookSubscriptionRecord }>(
    `/api/admin/webhooks/${String(webhookId)}`,
    payload,
  );
  return response.data.webhook;
}

export async function rotateWebhookSecretRequest(
  webhookId: number,
): Promise<WebhookSecretResponse> {
  const response = await apiClient.post<WebhookSecretResponse>(
    `/api/admin/webhooks/${String(webhookId)}/rotate-secret`,
  );
  return response.data;
}

export async function deleteWebhookRequest(webhookId: number): Promise<void> {
  await apiClient.delete(`/api/admin/webhooks/${String(webhookId)}`);
}

export async function listWebhookDeliveriesRequest(params?: {
  subscriptionId?: number;
  status?: string;
  limit?: number;
}): Promise<WebhookDeliveryRecord[]> {
  const response = await apiClient.get<{ data: WebhookDeliveryRecord[] }>(
    '/api/admin/webhooks/deliveries',
    { params },
  );
  return response.data.data;
}

export async function retryWebhookDeliveryRequest(
  deliveryId: number,
): Promise<WebhookDeliveryRecord> {
  const response = await apiClient.post<{ delivery: WebhookDeliveryRecord }>(
    `/api/admin/webhooks/deliveries/${String(deliveryId)}/retry`,
  );
  return response.data.delivery;
}

export async function listAuditLogsRequest(params: {
  entityType?: AuditEntityType | '';
  entityId?: string;
  actorType?: AuditActorType | '';
  action?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}): Promise<AuditLogListResponse> {
  const cleaned: Record<string, string | number> = { limit: params.limit ?? 25 };
  if (params.entityType) {
    cleaned.entityType = params.entityType;
  }
  if (params.entityId?.trim()) {
    cleaned.entityId = params.entityId.trim();
  }
  if (params.actorType) {
    cleaned.actorType = params.actorType;
  }
  if (params.action?.trim()) {
    cleaned.action = params.action.trim();
  }
  if (params.from) {
    cleaned.from = params.from;
  }
  if (params.to) {
    cleaned.to = params.to;
  }
  if (params.cursor) {
    cleaned.cursor = params.cursor;
  }

  const response = await apiClient.get<AuditLogListResponse>('/api/admin/audit-logs', {
    params: cleaned,
  });
  return response.data;
}

export async function getUrgentReferralsReportRequest(params: {
  from?: string;
  to?: string;
}): Promise<UrgentReferralsReport> {
  const cleaned: Record<string, string> = {};
  if (params.from) {
    cleaned.from = params.from;
  }
  if (params.to) {
    cleaned.to = params.to;
  }
  const response = await apiClient.get<UrgentReferralsReport>(
    '/api/admin/reports/urgent-referrals',
    { params: cleaned },
  );
  return response.data;
}

export async function getReferralsBySpecialtyReportRequest(params: {
  from?: string;
  to?: string;
}): Promise<ReferralsBySpecialtyReport> {
  const cleaned: Record<string, string> = {};
  if (params.from) {
    cleaned.from = params.from;
  }
  if (params.to) {
    cleaned.to = params.to;
  }
  const response = await apiClient.get<ReferralsBySpecialtyReport>(
    '/api/admin/reports/referrals-by-specialty',
    { params: cleaned },
  );
  return response.data;
}

export async function getAverageBookingTimeReportRequest(params: {
  from?: string;
  to?: string;
}): Promise<AverageBookingTimeReport> {
  const cleaned: Record<string, string> = {};
  if (params.from) {
    cleaned.from = params.from;
  }
  if (params.to) {
    cleaned.to = params.to;
  }
  const response = await apiClient.get<AverageBookingTimeReport>(
    '/api/admin/reports/average-booking-time',
    { params: cleaned },
  );
  return response.data;
}

export async function listReportExportsRequest(): Promise<ReportExportJobRecord[]> {
  const response = await apiClient.get<{ data: ReportExportJobRecord[] }>(
    '/api/admin/reports/exports',
  );
  return response.data.data;
}

export async function createReportExportRequest(payload: {
  from?: string;
  to?: string;
  state?: string;
  specialty?: string;
  urgency?: string;
}): Promise<ReportExportJobRecord> {
  const cleaned: Record<string, string> = {};
  if (payload.from) {
    cleaned.from = payload.from;
  }
  if (payload.to) {
    cleaned.to = payload.to;
  }
  if (payload.state) {
    cleaned.state = payload.state;
  }
  if (payload.specialty) {
    cleaned.specialty = payload.specialty;
  }
  if (payload.urgency) {
    cleaned.urgency = payload.urgency;
  }

  const response = await apiClient.post<{ exportJob: ReportExportJobRecord }>(
    '/api/admin/reports/exports',
    cleaned,
  );
  return response.data.exportJob;
}

export async function downloadReportExportBlob(exportId: number): Promise<Blob> {
  const response = await apiClient.get<Blob>(
    `/api/admin/reports/exports/${String(exportId)}/download`,
    {
      responseType: 'blob',
    },
  );
  return response.data;
}
