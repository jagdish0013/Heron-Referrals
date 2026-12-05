import axios from 'axios';

import type { LiveHealthResponse, ReadyHealthResponse } from '../types/health';

import { apiClient } from './client';

export async function fetchLiveHealth(): Promise<LiveHealthResponse> {
  const response = await apiClient.get<LiveHealthResponse>('/health/live');
  return response.data;
}

function isReadyHealthResponse(payload: unknown): payload is ReadyHealthResponse {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const candidate = payload as Partial<ReadyHealthResponse>;
  return (
    (candidate.status === 'ready' || candidate.status === 'not_ready') &&
    typeof candidate.instance === 'string' &&
    typeof candidate.dependencies === 'object'
  );
}

export async function fetchReadyHealth(): Promise<ReadyHealthResponse> {
  try {
    const response = await apiClient.get<ReadyHealthResponse>('/health/ready');
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error) && isReadyHealthResponse(error.response?.data)) {
      return error.response.data;
    }
    throw error;
  }
}
