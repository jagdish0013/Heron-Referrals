import type {
  CreateUserPayload,
  ListUsersParams,
  PaginatedUsersResponse,
  UpdateUserPayload,
  UserRecord,
} from '../types/auth';

import { apiClient } from './client';

export async function listUsersRequest(params: ListUsersParams): Promise<PaginatedUsersResponse> {
  const cleanedParams: Record<string, string | number> = {
    page: params.page ?? 1,
    limit: params.limit ?? 10,
  };
  if (params.search && params.search.trim().length > 0) {
    cleanedParams.search = params.search.trim();
  }
  if (params.role) {
    cleanedParams.role = params.role;
  }
  if (params.isActive) {
    cleanedParams.isActive = params.isActive;
  }

  const response = await apiClient.get<PaginatedUsersResponse>('/api/v1/users', {
    params: cleanedParams,
  });
  return response.data;
}

export async function createUserRequest(payload: CreateUserPayload): Promise<UserRecord> {
  const response = await apiClient.post<{ user: UserRecord }>('/api/v1/users', payload);
  return response.data.user;
}

export async function updateUserRequest(
  userId: number,
  payload: UpdateUserPayload,
): Promise<UserRecord> {
  const response = await apiClient.patch<{ user: UserRecord }>(
    `/api/v1/users/${String(userId)}`,
    payload,
  );
  return response.data.user;
}

export async function updateUserStatusRequest(
  userId: number,
  isActive: boolean,
): Promise<UserRecord> {
  const response = await apiClient.patch<{ user: UserRecord }>(
    `/api/v1/users/${String(userId)}/status`,
    {
      isActive,
    },
  );
  return response.data.user;
}
