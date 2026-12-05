import type {
  AuthSessionResponse,
  AuthUser,
  LoginPayload,
  UpdateProfilePayload,
} from '../types/auth';

import { apiClient } from './client';

export async function loginRequest(payload: LoginPayload): Promise<AuthSessionResponse> {
  const response = await apiClient.post<AuthSessionResponse>('/api/v1/auth/login', payload);
  return response.data;
}

export async function refreshSessionRequest(): Promise<AuthSessionResponse> {
  const response = await apiClient.post<AuthSessionResponse>('/api/v1/auth/refresh');
  return response.data;
}

export async function logoutRequest(): Promise<void> {
  await apiClient.post('/api/v1/auth/logout');
}

export async function updateProfileRequest(payload: UpdateProfilePayload): Promise<AuthUser> {
  const response = await apiClient.patch<{ user: AuthUser }>('/api/v1/auth/me', payload);
  return response.data.user;
}
