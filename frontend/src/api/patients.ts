import type {
  CreatePatientPayload,
  ListPatientsParams,
  PaginatedPatientsResponse,
  PatientRecord,
  UpdatePatientPayload,
} from '../types/referral';

import { apiClient } from './client';

export async function listPatientsRequest(
  params: ListPatientsParams,
): Promise<PaginatedPatientsResponse> {
  const cleanedParams: Record<string, string | number> = {
    page: params.page ?? 1,
    limit: params.limit ?? 10,
  };
  if (params.search && params.search.trim().length > 0) {
    cleanedParams.search = params.search.trim();
  }
  if (params.hasMrn) {
    cleanedParams.hasMrn = params.hasMrn;
  }

  const response = await apiClient.get<PaginatedPatientsResponse>('/api/v1/patients', {
    params: cleanedParams,
  });
  return response.data;
}

export async function createPatientRequest(payload: CreatePatientPayload): Promise<PatientRecord> {
  const response = await apiClient.post<{ patient: PatientRecord }>('/api/v1/patients', payload);
  return response.data.patient;
}

export async function updatePatientRequest(
  patientId: number,
  payload: UpdatePatientPayload,
): Promise<PatientRecord> {
  const response = await apiClient.patch<{ patient: PatientRecord }>(
    `/api/v1/patients/${String(patientId)}`,
    payload,
  );
  return response.data.patient;
}
