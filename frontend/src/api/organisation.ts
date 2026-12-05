import type { OrganisationSettings, UpdateOrganisationPayload } from '../types/auth';

import { apiClient } from './client';

export async function fetchOrganisationRequest(): Promise<OrganisationSettings> {
  const response = await apiClient.get<{ organisation: OrganisationSettings }>(
    '/api/v1/organisation',
  );
  return response.data.organisation;
}

export async function updateOrganisationRequest(
  payload: UpdateOrganisationPayload,
): Promise<OrganisationSettings> {
  const response = await apiClient.patch<{ organisation: OrganisationSettings }>(
    '/api/v1/organisation',
    payload,
  );
  return response.data.organisation;
}
