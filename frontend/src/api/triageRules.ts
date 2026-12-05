import type { SaveTriageRulePayload, TriageRule } from '../types/referral';

import { apiClient } from './client';

export async function listTriageRulesRequest(): Promise<TriageRule[]> {
  const response = await apiClient.get<{ data: TriageRule[] }>('/api/v1/triage-rules');
  return response.data.data;
}

export async function createTriageRuleRequest(payload: SaveTriageRulePayload): Promise<TriageRule> {
  const response = await apiClient.post<{ rule: TriageRule }>('/api/v1/triage-rules', payload);
  return response.data.rule;
}

export async function updateTriageRuleRequest(
  ruleId: number,
  payload: Partial<SaveTriageRulePayload>,
): Promise<TriageRule> {
  const response = await apiClient.patch<{ rule: TriageRule }>(
    `/api/v1/triage-rules/${String(ruleId)}`,
    payload,
  );
  return response.data.rule;
}

export async function updateTriageRuleStatusRequest(
  ruleId: number,
  isEnabled: boolean,
): Promise<TriageRule> {
  const response = await apiClient.patch<{ rule: TriageRule }>(
    `/api/v1/triage-rules/${String(ruleId)}/status`,
    { isEnabled },
  );
  return response.data.rule;
}

export async function reorderTriageRulesRequest(ruleIds: number[]): Promise<TriageRule[]> {
  const response = await apiClient.patch<{ data: TriageRule[] }>('/api/v1/triage-rules/reorder', {
    ruleIds,
  });
  return response.data.data;
}

export async function deleteTriageRuleRequest(ruleId: number): Promise<{ archived: boolean }> {
  const response = await apiClient.delete<{ archived: boolean }>(
    `/api/v1/triage-rules/${String(ruleId)}`,
  );
  return response.data;
}
