import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';

import { getApiBaseUrl } from '../utils/env';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

interface AuthClientHandlers {
  getAccessToken: () => string | null;
  refreshAccessToken: () => Promise<string | null>;
  onSessionExpired: () => void;
}

let handlers: AuthClientHandlers | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function configureApiAuthHandlers(nextHandlers: AuthClientHandlers | null): void {
  handlers = nextHandlers;
}

export const apiClient = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 10000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = handlers?.getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const AUTH_BYPASS_PATHS = ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout'];

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;
    const requestUrl = originalRequest?.url ?? '';
    const isAuthBypass = AUTH_BYPASS_PATHS.some((path) => requestUrl.includes(path));

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthBypass &&
      handlers
    ) {
      originalRequest._retry = true;
      refreshPromise ??= handlers.refreshAccessToken().finally(() => {
        refreshPromise = null;
      });
      const newToken = await refreshPromise;
      if (newToken) {
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(originalRequest);
      }
      handlers.onSessionExpired();
    }

    return Promise.reject(error);
  },
);

export interface VersionConflictDetails {
  isConflict: boolean;
  message: string;
  currentVersion?: number;
}

export function parseVersionConflictError(error: unknown): VersionConflictDetails {
  if (axios.isAxiosError(error) && error.response?.status === 409) {
    const data = error.response.data as
      | {
          code?: string;
          message?: string;
          currentVersion?: number;
          error?: { code?: string; message?: string };
        }
      | undefined;
    const code = data?.code ?? data?.error?.code;
    if (code === 'REFERRAL_VERSION_CONFLICT') {
      return {
        isConflict: true,
        message:
          data?.message ??
          data?.error?.message ??
          'This referral has been updated by another user. Please reload the latest information.',
        currentVersion: data?.currentVersion,
      };
    }
  }
  return { isConflict: false, message: '' };
}

export function extractApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      { message?: string; error?: { message?: string } } | undefined;
    if (data?.error?.message) {
      return data.error.message;
    }
    if (data?.message) {
      return data.message;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
