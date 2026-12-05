import type { PresenceViewer } from '../types/realtime';
import type {
  AssigneeFilterOption,
  CreatePatientPayload,
  ListReferralsParams,
  ManualCorrections,
  PaginatedReferralsResponse,
  PaginatedTriageQueueResponse,
  PatientRecord,
  ReferralBookingRecord,
  ReferralDetail,
  TriageDecisionType,
  TriageDetails,
  TriageNote,
  UploadReferralResponse,
  WorkflowHistoryEntry,
} from '../types/referral';

import { apiClient } from './client';

export async function listReferralsRequest(
  params: ListReferralsParams,
): Promise<PaginatedReferralsResponse> {
  const cleanedParams: Record<string, string | number> = {
    page: params.page ?? 1,
    limit: params.limit ?? 10,
    sortBy: params.sortBy ?? 'receivedAt',
    sortOrder: params.sortOrder ?? 'desc',
  };
  if (params.search && params.search.trim().length > 0) {
    cleanedParams.search = params.search.trim();
  }
  if (params.state) {
    cleanedParams.state = params.state;
  }
  if (params.processingStatus) {
    cleanedParams.processingStatus = params.processingStatus;
  }
  if (params.assignedClinicianId) {
    cleanedParams.assignedClinicianId = params.assignedClinicianId;
  }
  if (params.specialty) {
    cleanedParams.specialty = params.specialty;
  }
  if (params.urgency) {
    cleanedParams.urgency = params.urgency;
  }
  if (params.receivedFrom) {
    cleanedParams.receivedFrom = params.receivedFrom;
  }
  if (params.receivedTo) {
    cleanedParams.receivedTo = params.receivedTo;
  }
  if (params.overdueOnly) {
    cleanedParams.overdueOnly = 'true';
  }
  if (params.patientName && params.patientName.trim().length > 0) {
    cleanedParams.patientName = params.patientName.trim();
  }
  if (params.mrn && params.mrn.trim().length > 0) {
    cleanedParams.mrn = params.mrn.trim();
  }
  if (params.referringPractice && params.referringPractice.trim().length > 0) {
    cleanedParams.referringPractice = params.referringPractice.trim();
  }

  const response = await apiClient.get<PaginatedReferralsResponse>('/api/v1/referrals', {
    params: cleanedParams,
  });
  return response.data;
}

export async function listAssigneesRequest(): Promise<AssigneeFilterOption[]> {
  const response = await apiClient.get<{ data: AssigneeFilterOption[] }>(
    '/api/v1/referrals/assignees',
  );
  return response.data.data;
}

export async function getReferralRequest(referralId: number): Promise<ReferralDetail> {
  const response = await apiClient.get<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}`,
  );
  return response.data.referral;
}

export async function getReferralPresenceRequest(referralId: number): Promise<PresenceViewer[]> {
  const response = await apiClient.get<{ viewers: PresenceViewer[] }>(
    `/api/v1/referrals/${String(referralId)}/presence`,
  );
  return response.data.viewers;
}

export async function uploadReferralRequest(
  file: File,
  idempotencyKey: string,
  onProgress?: (percent: number) => void,
): Promise<UploadReferralResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await apiClient.post<UploadReferralResponse>('/api/v1/referrals', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
      'Idempotency-Key': idempotencyKey,
    },
    onUploadProgress: (event) => {
      if (event.total && onProgress) {
        onProgress(Math.round((event.loaded * 100) / event.total));
      }
    },
  });

  return response.data;
}

export async function fetchReferralLetterBlob(referralId: number): Promise<Blob> {
  const response = await apiClient.get<Blob>(`/api/v1/referrals/${String(referralId)}/letter`, {
    responseType: 'blob',
  });
  return response.data;
}

export async function updateExtractedDataRequest(
  referralId: number,
  payload: ManualCorrections & { expectedVersion?: number },
): Promise<ReferralDetail> {
  const response = await apiClient.patch<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}/extracted-data`,
    payload,
  );
  return response.data.referral;
}

export async function confirmSuggestedPatientRequest(
  referralId: number,
  patientId: number,
  expectedVersion?: number,
): Promise<ReferralDetail> {
  const response = await apiClient.post<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}/confirm-patient`,
    expectedVersion !== undefined ? { patientId, expectedVersion } : { patientId },
  );
  return response.data.referral;
}

export async function selectExistingPatientRequest(
  referralId: number,
  patientId: number,
  expectedVersion?: number,
): Promise<ReferralDetail> {
  const response = await apiClient.post<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}/select-patient`,
    expectedVersion !== undefined ? { patientId, expectedVersion } : { patientId },
  );
  return response.data.referral;
}

export async function createAndLinkPatientRequest(
  referralId: number,
  payload: CreatePatientPayload & { expectedVersion?: number },
): Promise<{ referral: ReferralDetail; patient: PatientRecord }> {
  const response = await apiClient.post<{ referral: ReferralDetail; patient: PatientRecord }>(
    `/api/v1/referrals/${String(referralId)}/create-patient`,
    payload,
  );
  return response.data;
}

export async function submitReferralForTriageRequest(
  referralId: number,
  expectedVersion?: number,
): Promise<ReferralDetail> {
  const response = await apiClient.post<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}/submit-for-triage`,
    expectedVersion !== undefined ? { expectedVersion } : {},
  );
  return response.data.referral;
}

export async function listTriageQueueRequest(
  params: ListReferralsParams,
): Promise<PaginatedTriageQueueResponse> {
  const cleanedParams: Record<string, string | number> = {
    page: params.page ?? 1,
    limit: params.limit ?? 10,
    sortOrder: params.sortOrder ?? 'desc',
  };
  if (params.state) {
    cleanedParams.state = params.state;
  }

  const response = await apiClient.get<PaginatedTriageQueueResponse>('/api/v1/triage/referrals', {
    params: cleanedParams,
  });
  return response.data;
}

export async function getTriageDetailsRequest(referralId: number): Promise<TriageDetails> {
  const response = await apiClient.get<TriageDetails>(
    `/api/v1/referrals/${String(referralId)}/triage`,
  );
  return response.data;
}

export async function submitTriageDecisionRequest(
  referralId: number,
  payload: { decision: TriageDecisionType; reason?: string; expectedVersion?: number },
): Promise<TriageDetails> {
  const response = await apiClient.post<TriageDetails>(
    `/api/v1/referrals/${String(referralId)}/triage-decisions`,
    payload,
  );
  return response.data;
}

export async function reassignTriageRequest(
  referralId: number,
  payload: { fromUserId?: number; toUserId: number; expectedVersion?: number },
): Promise<TriageDetails> {
  const response = await apiClient.patch<TriageDetails>(
    `/api/v1/referrals/${String(referralId)}/triage-assignments`,
    payload,
  );
  return response.data;
}

export async function listTriageNotesRequest(referralId: number): Promise<TriageNote[]> {
  const response = await apiClient.get<{ data: TriageNote[] }>(
    `/api/v1/referrals/${String(referralId)}/triage-notes`,
  );
  return response.data.data;
}

export async function createTriageNoteRequest(
  referralId: number,
  content: string,
): Promise<TriageNote> {
  const response = await apiClient.post<{ note: TriageNote }>(
    `/api/v1/referrals/${String(referralId)}/triage-notes`,
    { content },
  );
  return response.data.note;
}

export async function bookAppointmentRequest(
  referralId: number,
  payload: { appointmentAt: string; appointmentReference?: string; expectedVersion?: number },
): Promise<ReferralDetail> {
  const response = await apiClient.post<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}/book`,
    payload,
  );
  return response.data.referral;
}

export async function listBookingsRequest(referralId: number): Promise<ReferralBookingRecord[]> {
  const response = await apiClient.get<{ data: ReferralBookingRecord[] }>(
    `/api/v1/referrals/${String(referralId)}/bookings`,
  );
  return response.data.data;
}

export async function markReferralSeenRequest(
  referralId: number,
  appointmentReference: string,
  expectedVersion?: number,
): Promise<ReferralDetail> {
  const response = await apiClient.post<{ referral: ReferralDetail }>(
    `/api/v1/referrals/${String(referralId)}/seen`,
    expectedVersion !== undefined
      ? { appointmentReference, expectedVersion }
      : { appointmentReference },
  );
  return response.data.referral;
}

export async function listWorkflowHistoryRequest(
  referralId: number,
): Promise<WorkflowHistoryEntry[]> {
  const response = await apiClient.get<{ data: WorkflowHistoryEntry[] }>(
    `/api/v1/referrals/${String(referralId)}/history`,
  );
  return response.data.data;
}
