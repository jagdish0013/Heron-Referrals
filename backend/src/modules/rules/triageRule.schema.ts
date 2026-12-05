import { z } from 'zod';

import { idParamSchema, positiveIntIdSchema } from '../../common/identifiers.js';
import { SPECIALTIES, TRIAGE_PRIORITIES, URGENCY_LEVELS } from '../referrals/referral.types.js';

import {
  APPROVER_GROUPS,
  RULE_COMBINATORS,
  RULE_CONDITION_FIELDS,
  RULE_OPERATORS,
  RULE_OUTCOME_TYPES,
  type RuleConditionField,
  type RuleConditionValue,
  type RuleOperator,
} from './triageRule.types.js';

const conditionSchema = z
  .object({
    field: z.enum(RULE_CONDITION_FIELDS),
    operator: z.enum(RULE_OPERATORS),
    value: z.union([z.string(), z.number(), z.array(z.string())]),
  })
  .strict()
  .superRefine((cond, ctx) => {
    validateConditionCompatibility(cond.field, cond.operator, cond.value, ctx);
  });

function validateConditionCompatibility(
  field: RuleConditionField,
  operator: RuleOperator,
  value: RuleConditionValue,
  ctx: z.RefinementCtx,
): void {
  if (field === 'PATIENT_AGE') {
    if (operator === 'IS_ONE_OF') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'IS_ONE_OF operator is not supported for PATIENT_AGE',
        path: ['operator'],
      });
      return;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 150) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'PATIENT_AGE value must be an integer between 0 and 150',
        path: ['value'],
      });
    }
    return;
  }

  if (operator === 'GREATER_THAN' || operator === 'LESS_THAN') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `${operator} operator is only supported for PATIENT_AGE`,
      path: ['operator'],
    });
    return;
  }

  if (operator === 'IS_ONE_OF') {
    if (!Array.isArray(value) || value.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'IS_ONE_OF requires a non-empty array of values',
        path: ['value'],
      });
      return;
    }
    for (const item of value) {
      validateSingleFieldValue(field, item, ctx);
    }
    return;
  }

  if (typeof value !== 'string' || value.trim().length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Condition value must be a non-empty string',
      path: ['value'],
    });
    return;
  }

  validateSingleFieldValue(field, value, ctx);
}

function validateSingleFieldValue(
  field: Exclude<RuleConditionField, 'PATIENT_AGE'>,
  value: string,
  ctx: z.RefinementCtx,
): void {
  if (field === 'URGENCY' && !(URGENCY_LEVELS as readonly string[]).includes(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid urgency value: ${value}`,
      path: ['value'],
    });
  } else if (field === 'SPECIALTY' && !(SPECIALTIES as readonly string[]).includes(value)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid specialty value: ${value}`,
      path: ['value'],
    });
  } else if (field === 'REFERRING_PRACTICE' && value.trim().length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Referring practice value cannot be empty',
      path: ['value'],
    });
  }
}

export const triageRuleIdParamsSchema = idParamSchema('triage rule ID');

const baseRuleObjectSchema = z.object({
  name: z.string().trim().min(2, 'Rule name is required').max(150),
  description: z.string().trim().max(500).nullable().optional(),
  isEnabled: z.boolean().default(true),
  conditionCombinator: z.enum(RULE_COMBINATORS),
  conditions: z.array(conditionSchema).min(1, 'At least one condition is required').max(20),
  outcomeType: z.enum(RULE_OUTCOME_TYPES),
  requiredAcceptanceCount: z.coerce.number().int().min(1).max(3).nullable().optional(),
  approverGroup: z.enum(APPROVER_GROUPS).nullable().optional(),
  namedUserIds: z.array(positiveIntIdSchema('user ID')).nullable().optional(),
  priority: z.enum(TRIAGE_PRIORITIES).default('NORMAL'),
  autoRejectReason: z.string().trim().max(1000).nullable().optional(),
});

function validateRuleOutcome(
  data: z.infer<typeof baseRuleObjectSchema>,
  ctx: z.RefinementCtx,
): void {
  if (data.outcomeType === 'AUTO_REJECT') {
    if (!data.autoRejectReason || data.autoRejectReason.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A rejection reason is required for automatic rejection rules',
        path: ['autoRejectReason'],
      });
    }
    return;
  }

  if (!data.requiredAcceptanceCount || ![1, 2, 3].includes(data.requiredAcceptanceCount)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Required acceptance count must be 1, 2, or 3',
      path: ['requiredAcceptanceCount'],
    });
  }

  if (!data.approverGroup) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Approver group is required for acceptance rules',
      path: ['approverGroup'],
    });
    return;
  }

  if (data.approverGroup === 'NAMED_USERS') {
    const uniqueUsers = new Set(data.namedUserIds ?? []);
    if (uniqueUsers.size === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one named user must be selected',
        path: ['namedUserIds'],
      });
    } else if (data.requiredAcceptanceCount && uniqueUsers.size < data.requiredAcceptanceCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Selected named users count must be at least the required acceptance count',
        path: ['namedUserIds'],
      });
    }
  }
}

export const createTriageRuleBodySchema = baseRuleObjectSchema
  .strict()
  .superRefine(validateRuleOutcome);

export const updateTriageRuleBodySchema = baseRuleObjectSchema
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const updateTriageRuleStatusBodySchema = z
  .object({
    isEnabled: z.boolean(),
  })
  .strict();

export const reorderTriageRulesBodySchema = z
  .object({
    ruleIds: z
      .array(positiveIntIdSchema('triage rule ID'))
      .min(1, 'At least one rule ID is required'),
  })
  .strict();

export type CreateTriageRuleInput = z.infer<typeof createTriageRuleBodySchema>;
export type UpdateTriageRuleInput = z.infer<typeof updateTriageRuleBodySchema>;
export type UpdateTriageRuleStatusInput = z.infer<typeof updateTriageRuleStatusBodySchema>;
export type ReorderTriageRulesInput = z.infer<typeof reorderTriageRulesBodySchema>;
