import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { extractApiErrorMessage } from '../api/client';
import {
  createTriageRuleRequest,
  deleteTriageRuleRequest,
  listTriageRulesRequest,
  reorderTriageRulesRequest,
  updateTriageRuleRequest,
  updateTriageRuleStatusRequest,
} from '../api/triageRules';
import { listUsersRequest } from '../api/users';
import type {
  ApproverGroup,
  RuleCombinator,
  RuleConditionField,
  RuleConditionValue,
  RuleOperator,
  RuleOutcomeType,
  SaveTriageRulePayload,
  TriagePriority,
  TriageRule,
} from '../types/referral';
import { SPECIALTY_OPTIONS, URGENCY_OPTIONS } from '../utils/referralConstants';

const FIELD_OPTIONS: RuleConditionField[] = [
  'URGENCY',
  'SPECIALTY',
  'REFERRING_PRACTICE',
  'PATIENT_AGE',
];

const PRIORITY_OPTIONS: TriagePriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const APPROVER_GROUP_OPTIONS: ApproverGroup[] = ['ALL_CLINICIANS', 'ALL_ADMINS', 'NAMED_USERS'];

interface EditableCondition {
  field: RuleConditionField;
  operator: RuleOperator;
  singleValue: string;
  multiValues: string[];
}

interface RuleFormState {
  name: string;
  description: string;
  isEnabled: boolean;
  conditionCombinator: RuleCombinator;
  conditions: EditableCondition[];
  outcomeType: RuleOutcomeType;
  requiredAcceptanceCount: number;
  approverGroup: ApproverGroup;
  namedUserIds: number[];
  priority: TriagePriority;
  autoRejectReason: string;
}

function getAllowedOperatorsForField(field: RuleConditionField): RuleOperator[] {
  if (field === 'PATIENT_AGE') {
    return ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN'];
  }
  return ['EQUALS', 'NOT_EQUALS', 'IS_ONE_OF'];
}

function getDefaultSingleValue(field: RuleConditionField): string {
  if (field === 'URGENCY') {
    return 'Urgent';
  }
  if (field === 'SPECIALTY') {
    return 'Cardiology';
  }
  if (field === 'PATIENT_AGE') {
    return '60';
  }
  return '';
}

function createEmptyCondition(): EditableCondition {
  return {
    field: 'URGENCY',
    operator: 'EQUALS',
    singleValue: 'Urgent',
    multiValues: ['Urgent'],
  };
}

const INITIAL_RULE_FORM: RuleFormState = {
  name: '',
  description: '',
  isEnabled: true,
  conditionCombinator: 'AND',
  conditions: [createEmptyCondition()],
  outcomeType: 'REQUIRE_ACCEPTANCES',
  requiredAcceptanceCount: 1,
  approverGroup: 'ALL_CLINICIANS',
  namedUserIds: [],
  priority: 'NORMAL',
  autoRejectReason: '',
};

function toRuleFormState(rule: TriageRule): RuleFormState {
  return {
    name: rule.name,
    description: rule.description ?? '',
    isEnabled: rule.isEnabled,
    conditionCombinator: rule.conditionCombinator,
    conditions: rule.conditions.map((cond) => ({
      field: cond.field,
      operator: cond.operator,
      singleValue: Array.isArray(cond.value) ? (cond.value[0] ?? '') : String(cond.value),
      multiValues: Array.isArray(cond.value) ? cond.value : [String(cond.value)],
    })),
    outcomeType: rule.outcomeType,
    requiredAcceptanceCount: rule.requiredAcceptanceCount ?? 1,
    approverGroup: rule.approverGroup ?? 'ALL_CLINICIANS',
    namedUserIds: rule.namedUserIds ?? [],
    priority: rule.priority,
    autoRejectReason: rule.autoRejectReason ?? '',
  };
}

function formatConditionSummary(cond: {
  field: RuleConditionField;
  operator: RuleOperator;
  value: RuleConditionValue;
}): string {
  const val = Array.isArray(cond.value) ? `[${cond.value.join(', ')}]` : String(cond.value);
  return `${cond.field} ${cond.operator} ${val}`;
}

export function AdminTriageRulesPage() {
  const queryClient = useQueryClient();

  const [formMode, setFormMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [formState, setFormState] = useState<RuleFormState>(INITIAL_RULE_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingDeleteRule, setPendingDeleteRule] = useState<TriageRule | null>(null);

  const rulesQuery = useQuery({
    queryKey: ['triage-rules'],
    queryFn: listTriageRulesRequest,
  });

  const usersQuery = useQuery({
    queryKey: ['users', 'triage-rule-approvers'],
    queryFn: () => listUsersRequest({ page: 1, limit: 100, isActive: 'true' }),
  });

  const eligibleApproverUsers = (usersQuery.data?.data ?? []).filter(
    (u) => u.role === 'ADMIN' || u.role === 'CLINICIAN',
  );

  const invalidateRules = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['triage-rules'] });
  };

  const createMutation = useMutation({
    mutationFn: createTriageRuleRequest,
    onSuccess: async () => {
      await invalidateRules();
      setFormMode('closed');
      setFormState(INITIAL_RULE_FORM);
      setFormError(null);
    },
    onError: (error) => {
      setFormError(extractApiErrorMessage(error, 'Failed to create triage rule.'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<SaveTriageRulePayload> }) =>
      updateTriageRuleRequest(id, payload),
    onSuccess: async () => {
      await invalidateRules();
      setFormMode('closed');
      setEditingRuleId(null);
      setFormError(null);
    },
    onError: (error) => {
      setFormError(extractApiErrorMessage(error, 'Failed to update triage rule.'));
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isEnabled }: { id: number; isEnabled: boolean }) =>
      updateTriageRuleStatusRequest(id, isEnabled),
    onSuccess: async () => {
      setActionError(null);
      await invalidateRules();
    },
    onError: (error) => {
      setActionError(extractApiErrorMessage(error, 'Failed to update rule status.'));
    },
  });

  const reorderMutation = useMutation({
    mutationFn: reorderTriageRulesRequest,
    onSuccess: async () => {
      setActionError(null);
      await invalidateRules();
    },
    onError: (error) => {
      setActionError(extractApiErrorMessage(error, 'Failed to reorder rules.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteTriageRuleRequest,
    onSuccess: async () => {
      setPendingDeleteRule(null);
      setActionError(null);
      await invalidateRules();
    },
    onError: (error) => {
      setActionError(extractApiErrorMessage(error, 'Failed to delete rule.'));
    },
  });

  const handleMoveRule = (rules: TriageRule[], index: number, direction: -1 | 1): void => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= rules.length) {
      return;
    }
    const nextOrder = [...rules];
    const current = nextOrder[index];
    const swap = nextOrder[targetIndex];
    if (!current || !swap) {
      return;
    }
    nextOrder[index] = swap;
    nextOrder[targetIndex] = current;
    reorderMutation.mutate(nextOrder.map((r) => r.id));
  };

  const handleConditionChange = (index: number, patch: Partial<EditableCondition>): void => {
    setFormState((prev) => ({
      ...prev,
      conditions: prev.conditions.map((cond, idx) => {
        if (idx !== index) {
          return cond;
        }
        const updated = { ...cond, ...patch };
        if (patch.field && patch.field !== cond.field) {
          const allowedOps = getAllowedOperatorsForField(patch.field);
          updated.operator = allowedOps[0] ?? 'EQUALS';
          updated.singleValue = getDefaultSingleValue(patch.field);
          updated.multiValues = updated.singleValue ? [updated.singleValue] : [];
        }
        return updated;
      }),
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!formState.name.trim()) {
      setFormError('Rule name is required.');
      return;
    }

    if (formState.conditions.length === 0) {
      setFormError('At least one condition is required.');
      return;
    }

    const parsedConditions: SaveTriageRulePayload['conditions'] = [];
    for (const cond of formState.conditions) {
      if (cond.field === 'PATIENT_AGE') {
        const numeric = Number(cond.singleValue);
        if (!Number.isInteger(numeric) || numeric < 0 || numeric > 150) {
          setFormError('Patient age condition must be an integer between 0 and 150.');
          return;
        }
        parsedConditions.push({
          field: cond.field,
          operator: cond.operator,
          value: numeric,
        });
      } else if (cond.operator === 'IS_ONE_OF') {
        const values =
          cond.field === 'REFERRING_PRACTICE'
            ? cond.singleValue
                .split(',')
                .map((v) => v.trim())
                .filter((v) => v.length > 0)
            : cond.multiValues;
        if (values.length === 0) {
          setFormError('Select or enter at least one value for IS_ONE_OF.');
          return;
        }
        parsedConditions.push({
          field: cond.field,
          operator: cond.operator,
          value: values,
        });
      } else {
        if (!cond.singleValue.trim()) {
          setFormError('All condition values must be filled in.');
          return;
        }
        parsedConditions.push({
          field: cond.field,
          operator: cond.operator,
          value: cond.singleValue.trim(),
        });
      }
    }

    if (formState.outcomeType === 'AUTO_REJECT' && !formState.autoRejectReason.trim()) {
      setFormError('A rejection reason is mandatory for automatic rejection.');
      return;
    }

    if (
      formState.outcomeType === 'REQUIRE_ACCEPTANCES' &&
      formState.approverGroup === 'NAMED_USERS' &&
      formState.namedUserIds.length < formState.requiredAcceptanceCount
    ) {
      setFormError('Select at least as many named approvers as the required acceptance count.');
      return;
    }

    const payload: SaveTriageRulePayload = {
      name: formState.name.trim(),
      description: formState.description.trim() || null,
      isEnabled: formState.isEnabled,
      conditionCombinator: formState.conditionCombinator,
      conditions: parsedConditions,
      outcomeType: formState.outcomeType,
      priority: formState.priority,
      ...(formState.outcomeType === 'AUTO_REJECT'
        ? {
            autoRejectReason: formState.autoRejectReason.trim(),
            requiredAcceptanceCount: null,
            approverGroup: null,
            namedUserIds: null,
          }
        : {
            requiredAcceptanceCount: formState.requiredAcceptanceCount,
            approverGroup: formState.approverGroup,
            namedUserIds: formState.approverGroup === 'NAMED_USERS' ? formState.namedUserIds : null,
            autoRejectReason: null,
          }),
    };

    setFormError(null);
    if (formMode === 'create') {
      createMutation.mutate(payload);
    } else if (formMode === 'edit' && editingRuleId) {
      updateMutation.mutate({ id: editingRuleId, payload });
    }
  };

  const rules = rulesQuery.data ?? [];
  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <section className="page-section">
      <div className="dashboard-header">
        <div>
          <h1>Triage Rules</h1>
          <p className="subtitle">
            Rules are evaluated top-to-bottom. The first matching enabled rule determines triage
            routing; otherwise the default policy (1 Clinician, NORMAL priority) applies.
          </p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setFormMode('create');
            setEditingRuleId(null);
            setFormState(INITIAL_RULE_FORM);
            setFormError(null);
          }}
        >
          New Triage Rule
        </button>
      </div>

      {actionError ? (
        <div className="form-alert" role="alert">
          {actionError}
        </div>
      ) : null}

      {pendingDeleteRule ? (
        <div className="confirm-box" role="dialog" aria-label="Confirm delete rule">
          <p>
            Delete or archive rule <strong>{pendingDeleteRule.name}</strong>? Rules previously
            applied to referrals are safely archived to preserve historical evaluations.
          </p>
          <div className="actions-cell">
            <button
              type="button"
              className="primary-button"
              disabled={deleteMutation.isPending}
              onClick={() => {
                deleteMutation.mutate(pendingDeleteRule.id);
              }}
            >
              Confirm Delete
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setPendingDeleteRule(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {formMode !== 'closed' ? (
        <div className="summary-card form-panel">
          <div className="panel-header">
            <h2>{formMode === 'create' ? 'Create Triage Rule' : 'Edit Triage Rule'}</h2>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setFormMode('closed');
                setEditingRuleId(null);
              }}
            >
              Cancel
            </button>
          </div>

          <form className="stack-form" onSubmit={handleSubmit}>
            {formError ? (
              <div className="form-alert" role="alert">
                {formError}
              </div>
            ) : null}

            <div className="grid-form">
              <div className="form-field">
                <label htmlFor="rule-name">Rule Name</label>
                <input
                  id="rule-name"
                  type="text"
                  value={formState.name}
                  onChange={(event) => {
                    setFormState((prev) => ({ ...prev, name: event.target.value }));
                  }}
                />
              </div>

              <div className="form-field">
                <label htmlFor="rule-combinator">Condition Combinator</label>
                <select
                  id="rule-combinator"
                  value={formState.conditionCombinator}
                  onChange={(event) => {
                    setFormState((prev) => ({
                      ...prev,
                      conditionCombinator: event.target.value as RuleCombinator,
                    }));
                  }}
                >
                  <option value="AND">Match ALL conditions (AND)</option>
                  <option value="OR">Match ANY condition (OR)</option>
                </select>
              </div>

              <div className="form-field full-span">
                <label htmlFor="rule-description">Description (Optional)</label>
                <input
                  id="rule-description"
                  type="text"
                  value={formState.description}
                  onChange={(event) => {
                    setFormState((prev) => ({ ...prev, description: event.target.value }));
                  }}
                />
              </div>
            </div>

            <div className="subpanel">
              <div className="panel-header">
                <h3>Conditions</h3>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setFormState((prev) => ({
                      ...prev,
                      conditions: [...prev.conditions, createEmptyCondition()],
                    }));
                  }}
                >
                  Add Condition
                </button>
              </div>

              {formState.conditions.map((cond, index) => {
                const allowedOperators = getAllowedOperatorsForField(cond.field);
                return (
                  <div key={`cond-${String(index)}`} className="condition-row">
                    <select
                      aria-label={`Condition ${String(index + 1)} field`}
                      value={cond.field}
                      onChange={(event) => {
                        handleConditionChange(index, {
                          field: event.target.value as RuleConditionField,
                        });
                      }}
                    >
                      {FIELD_OPTIONS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Condition ${String(index + 1)} operator`}
                      value={cond.operator}
                      onChange={(event) => {
                        handleConditionChange(index, {
                          operator: event.target.value as RuleOperator,
                        });
                      }}
                    >
                      {allowedOperators.map((op) => (
                        <option key={op} value={op}>
                          {op}
                        </option>
                      ))}
                    </select>

                    {cond.field === 'URGENCY' && cond.operator !== 'IS_ONE_OF' ? (
                      <select
                        aria-label={`Condition ${String(index + 1)} value`}
                        value={cond.singleValue}
                        onChange={(event) => {
                          handleConditionChange(index, { singleValue: event.target.value });
                        }}
                      >
                        {URGENCY_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    ) : cond.field === 'SPECIALTY' && cond.operator !== 'IS_ONE_OF' ? (
                      <select
                        aria-label={`Condition ${String(index + 1)} value`}
                        value={cond.singleValue}
                        onChange={(event) => {
                          handleConditionChange(index, { singleValue: event.target.value });
                        }}
                      >
                        {SPECIALTY_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    ) : (cond.field === 'URGENCY' || cond.field === 'SPECIALTY') &&
                      cond.operator === 'IS_ONE_OF' ? (
                      <div className="checkbox-group">
                        {(cond.field === 'URGENCY' ? URGENCY_OPTIONS : SPECIALTY_OPTIONS).map(
                          (option) => {
                            const checked = cond.multiValues.includes(option);
                            return (
                              <label key={option} className="checkbox-field">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) => {
                                    const nextMulti = event.target.checked
                                      ? [...cond.multiValues, option]
                                      : cond.multiValues.filter((item) => item !== option);
                                    handleConditionChange(index, { multiValues: nextMulti });
                                  }}
                                />
                                <span>{option}</span>
                              </label>
                            );
                          },
                        )}
                      </div>
                    ) : cond.field === 'PATIENT_AGE' ? (
                      <input
                        aria-label={`Condition ${String(index + 1)} value`}
                        type="number"
                        min={0}
                        max={150}
                        value={cond.singleValue}
                        onChange={(event) => {
                          handleConditionChange(index, { singleValue: event.target.value });
                        }}
                      />
                    ) : (
                      <input
                        aria-label={`Condition ${String(index + 1)} value`}
                        type="text"
                        placeholder={
                          cond.operator === 'IS_ONE_OF'
                            ? 'Comma-separated practices'
                            : 'Practice name'
                        }
                        value={cond.singleValue}
                        onChange={(event) => {
                          handleConditionChange(index, { singleValue: event.target.value });
                        }}
                      />
                    )}

                    <button
                      type="button"
                      className="secondary-button"
                      disabled={formState.conditions.length <= 1}
                      onClick={() => {
                        setFormState((prev) => ({
                          ...prev,
                          conditions: prev.conditions.filter((_, idx) => idx !== index),
                        }));
                      }}
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="grid-form subpanel">
              <div className="form-field">
                <label htmlFor="rule-outcome">Outcome Type</label>
                <select
                  id="rule-outcome"
                  value={formState.outcomeType}
                  onChange={(event) => {
                    setFormState((prev) => ({
                      ...prev,
                      outcomeType: event.target.value as RuleOutcomeType,
                    }));
                  }}
                >
                  <option value="REQUIRE_ACCEPTANCES">Require Acceptances</option>
                  <option value="AUTO_REJECT">Automatic Rejection</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="rule-priority">Triage Priority</label>
                <select
                  id="rule-priority"
                  value={formState.priority}
                  onChange={(event) => {
                    setFormState((prev) => ({
                      ...prev,
                      priority: event.target.value as TriagePriority,
                    }));
                  }}
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {formState.outcomeType === 'REQUIRE_ACCEPTANCES' ? (
                <>
                  <div className="form-field">
                    <label htmlFor="rule-count">Required Acceptances</label>
                    <select
                      id="rule-count"
                      value={String(formState.requiredAcceptanceCount)}
                      onChange={(event) => {
                        setFormState((prev) => ({
                          ...prev,
                          requiredAcceptanceCount: Number(event.target.value),
                        }));
                      }}
                    >
                      <option value="1">1</option>
                      <option value="2">2</option>
                      <option value="3">3</option>
                    </select>
                  </div>

                  <div className="form-field">
                    <label htmlFor="rule-group">Approver Group</label>
                    <select
                      id="rule-group"
                      value={formState.approverGroup}
                      onChange={(event) => {
                        setFormState((prev) => ({
                          ...prev,
                          approverGroup: event.target.value as ApproverGroup,
                        }));
                      }}
                    >
                      {APPROVER_GROUP_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>

                  {formState.approverGroup === 'NAMED_USERS' ? (
                    <div className="form-field full-span">
                      <label>Named Approvers (Clinicians &amp; Admins)</label>
                      <div className="checkbox-group">
                        {eligibleApproverUsers.map((u) => (
                          <label key={u.id} className="checkbox-field">
                            <input
                              type="checkbox"
                              checked={formState.namedUserIds.includes(u.id)}
                              onChange={(event) => {
                                setFormState((prev) => ({
                                  ...prev,
                                  namedUserIds: event.target.checked
                                    ? [...prev.namedUserIds, u.id]
                                    : prev.namedUserIds.filter((id) => id !== u.id),
                                }));
                              }}
                            />
                            <span>
                              {u.firstName} {u.lastName} ({u.role})
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="form-field full-span">
                  <label htmlFor="rule-reject-reason">Automatic Rejection Reason</label>
                  <input
                    id="rule-reject-reason"
                    type="text"
                    value={formState.autoRejectReason}
                    onChange={(event) => {
                      setFormState((prev) => ({
                        ...prev,
                        autoRejectReason: event.target.value,
                      }));
                    }}
                  />
                </div>
              )}

              <label className="checkbox-field full-span">
                <input
                  type="checkbox"
                  checked={formState.isEnabled}
                  onChange={(event) => {
                    setFormState((prev) => ({ ...prev, isEnabled: event.target.checked }));
                  }}
                />
                <span>Rule Enabled</span>
              </label>
            </div>

            <div>
              <button type="submit" className="primary-button" disabled={isSaving}>
                {isSaving ? 'Saving Rule...' : formMode === 'create' ? 'Save Rule' : 'Update Rule'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      <div className="summary-card">
        {rulesQuery.isLoading ? (
          <p className="muted">Loading triage rules...</p>
        ) : rulesQuery.isError ? (
          <p className="error-text">
            {extractApiErrorMessage(rulesQuery.error, 'Failed to load triage rules.')}
          </p>
        ) : rules.length === 0 ? (
          <p className="muted">
            No custom triage rules configured. Default policy (1 Clinician, NORMAL priority)
            applies.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Rule</th>
                  <th>Conditions</th>
                  <th>Outcome</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule, index) => (
                  <tr key={rule.id}>
                    <td>#{index + 1}</td>
                    <td>
                      <strong>{rule.name}</strong>
                      {rule.description ? <div className="muted">{rule.description}</div> : null}
                    </td>
                    <td>
                      <div className="muted">
                        ({rule.conditionCombinator}){' '}
                        {rule.conditions
                          .map(formatConditionSummary)
                          .join(` ${rule.conditionCombinator} `)}
                      </div>
                    </td>
                    <td>
                      {rule.outcomeType === 'AUTO_REJECT' ? (
                        <span className="status-pill status-down">AUTO REJECT</span>
                      ) : (
                        <span>
                          {rule.requiredAcceptanceCount} × {rule.approverGroup} ({rule.priority})
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`status-pill ${rule.isEnabled ? 'status-up' : 'status-down'}`}
                      >
                        {rule.isEnabled ? 'ENABLED' : 'DISABLED'}
                      </span>
                    </td>
                    <td className="actions-cell">
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={index === 0 || reorderMutation.isPending}
                        onClick={() => {
                          handleMoveRule(rules, index, -1);
                        }}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={index === rules.length - 1 || reorderMutation.isPending}
                        onClick={() => {
                          handleMoveRule(rules, index, 1);
                        }}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          statusMutation.mutate({ id: rule.id, isEnabled: !rule.isEnabled });
                        }}
                      >
                        {rule.isEnabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setFormMode('edit');
                          setEditingRuleId(rule.id);
                          setFormState(toRuleFormState(rule));
                          setFormError(null);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setPendingDeleteRule(rule);
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
