import type { TriageRuleSnapshot } from '../triage/triageEvaluation.model.js';

import type { TriageRule } from './triageRule.model.js';
import type { RuleConditionField, RuleConditionValue, RuleOperator } from './triageRule.types.js';

export interface RuleEvaluationInput {
  urgency: string | null;
  specialty: string | null;
  referringPractice: string | null;
  patientAgeYears: number;
}

export interface RuleEvaluationResult {
  matchedRule: TriageRule | null;
  isDefaultRule: boolean;
  snapshot: TriageRuleSnapshot;
}

function buildDefaultRuleSnapshot(): TriageRuleSnapshot {
  return {
    ruleId: null,
    name: 'Default Triage Policy',
    conditionCombinator: 'AND',
    conditions: [],
    outcomeType: 'REQUIRE_ACCEPTANCES',
    requiredAcceptanceCount: 1,
    approverGroup: 'ALL_CLINICIANS',
    namedUserIds: null,
    priority: 'NORMAL',
    autoRejectReason: null,
  };
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function evaluateSingleCondition(
  condition: {
    field: RuleConditionField;
    operator: RuleOperator;
    value: RuleConditionValue;
  },
  input: RuleEvaluationInput,
): boolean {
  if (condition.field === 'PATIENT_AGE') {
    const targetAge =
      typeof condition.value === 'number' ? condition.value : Number(condition.value);
    if (!Number.isFinite(targetAge)) {
      return false;
    }

    switch (condition.operator) {
      case 'EQUALS':
        return input.patientAgeYears === targetAge;
      case 'NOT_EQUALS':
        return input.patientAgeYears !== targetAge;
      case 'GREATER_THAN':
        return input.patientAgeYears > targetAge;
      case 'LESS_THAN':
        return input.patientAgeYears < targetAge;
      default:
        return false;
    }
  }

  let actualValue: string | null = null;
  if (condition.field === 'URGENCY') {
    actualValue = input.urgency;
  } else if (condition.field === 'SPECIALTY') {
    actualValue = input.specialty;
  } else {
    actualValue = input.referringPractice;
  }

  const normalizedActual = normalizeText(actualValue);

  if (condition.operator === 'IS_ONE_OF') {
    if (!Array.isArray(condition.value) || !normalizedActual) {
      return false;
    }
    const allowed = new Set(condition.value.map((item) => normalizeText(item)));
    return allowed.has(normalizedActual);
  }

  const targetString = typeof condition.value === 'string' ? normalizeText(condition.value) : '';
  if (condition.operator === 'EQUALS') {
    return normalizedActual.length > 0 && normalizedActual === targetString;
  }
  if (condition.operator === 'NOT_EQUALS') {
    return normalizedActual !== targetString;
  }

  return false;
}

export function evaluateTriageRules(
  rules: TriageRule[],
  input: RuleEvaluationInput,
): RuleEvaluationResult {
  const orderedEnabledRules = rules
    .filter((rule) => rule.isEnabled && !rule.isArchived)
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) {
        return a.sortOrder - b.sortOrder;
      }
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

  for (const rule of orderedEnabledRules) {
    const conditions = [...(rule.conditions ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
    if (conditions.length === 0) {
      continue;
    }

    const matches =
      rule.conditionCombinator === 'AND'
        ? conditions.every((condition) => evaluateSingleCondition(condition, input))
        : conditions.some((condition) => evaluateSingleCondition(condition, input));

    if (matches) {
      return {
        matchedRule: rule,
        isDefaultRule: false,
        snapshot: {
          ruleId: rule.id,
          name: rule.name,
          conditionCombinator: rule.conditionCombinator,
          conditions: conditions.map((c) => ({
            field: c.field,
            operator: c.operator,
            value: c.value,
          })),
          outcomeType: rule.outcomeType,
          requiredAcceptanceCount: rule.requiredAcceptanceCount,
          approverGroup: rule.approverGroup,
          namedUserIds: rule.namedUserIds,
          priority: rule.priority,
          autoRejectReason: rule.autoRejectReason,
        },
      };
    }
  }

  return {
    matchedRule: null,
    isDefaultRule: true,
    snapshot: buildDefaultRuleSnapshot(),
  };
}
