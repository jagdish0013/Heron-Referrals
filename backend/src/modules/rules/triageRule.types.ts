export const RULE_CONDITION_FIELDS = [
  'URGENCY',
  'SPECIALTY',
  'REFERRING_PRACTICE',
  'PATIENT_AGE',
] as const;
export type RuleConditionField = (typeof RULE_CONDITION_FIELDS)[number];

export const RULE_OPERATORS = [
  'EQUALS',
  'NOT_EQUALS',
  'GREATER_THAN',
  'LESS_THAN',
  'IS_ONE_OF',
] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

export const RULE_COMBINATORS = ['AND', 'OR'] as const;
export type RuleCombinator = (typeof RULE_COMBINATORS)[number];

export const RULE_OUTCOME_TYPES = ['REQUIRE_ACCEPTANCES', 'AUTO_REJECT'] as const;
export type RuleOutcomeType = (typeof RULE_OUTCOME_TYPES)[number];

export const APPROVER_GROUPS = ['ALL_CLINICIANS', 'ALL_ADMINS', 'NAMED_USERS'] as const;
export type ApproverGroup = (typeof APPROVER_GROUPS)[number];

export type RuleConditionValue = string | number | string[];
