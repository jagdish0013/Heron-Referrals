import { Op, type Transaction } from 'sequelize';

import { AppError } from '../../common/errors.js';
import { sequelize } from '../../database/index.js';
import {
  Referral,
  TriageEvaluation,
  TriageRule,
  TriageRuleCondition,
  User,
} from '../../database/models.js';
import { recordAuditLog } from '../audit/audit.service.js';
import type { TriagePriority } from '../referrals/referral.types.js';

import type { CreateTriageRuleInput, UpdateTriageRuleInput } from './triageRule.schema.js';
import type {
  ApproverGroup,
  RuleCombinator,
  RuleConditionField,
  RuleConditionValue,
  RuleOperator,
  RuleOutcomeType,
} from './triageRule.types.js';

export interface TriageRuleConditionDto {
  id: number;
  field: RuleConditionField;
  operator: RuleOperator;
  value: RuleConditionValue;
  sortOrder: number;
}

export interface TriageRuleDto {
  id: number;
  organisationId: number;
  name: string;
  description: string | null;
  isEnabled: boolean;
  sortOrder: number;
  conditionCombinator: RuleCombinator;
  conditions: TriageRuleConditionDto[];
  outcomeType: RuleOutcomeType;
  requiredAcceptanceCount: number | null;
  approverGroup: ApproverGroup | null;
  namedUserIds: number[] | null;
  priority: TriagePriority;
  autoRejectReason: string | null;
  createdAt: string;
  updatedAt: string;
}

function toTriageRuleDto(rule: TriageRule): TriageRuleDto {
  const sortedConditions = [...(rule.conditions ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    id: rule.id,
    organisationId: rule.organisationId,
    name: rule.name,
    description: rule.description,
    isEnabled: rule.isEnabled,
    sortOrder: rule.sortOrder,
    conditionCombinator: rule.conditionCombinator,
    conditions: sortedConditions.map((condition) => ({
      id: condition.id,
      field: condition.field,
      operator: condition.operator,
      value: condition.value,
      sortOrder: condition.sortOrder,
    })),
    outcomeType: rule.outcomeType,
    requiredAcceptanceCount: rule.requiredAcceptanceCount,
    approverGroup: rule.approverGroup,
    namedUserIds: rule.namedUserIds,
    priority: rule.priority,
    autoRejectReason: rule.autoRejectReason,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

async function validateApproverConfiguration(
  organisationId: number,
  params: {
    outcomeType: RuleOutcomeType;
    requiredAcceptanceCount: number | null | undefined;
    approverGroup: ApproverGroup | null | undefined;
    namedUserIds: number[] | null | undefined;
  },
  transaction?: Transaction,
): Promise<{
  requiredAcceptanceCount: number | null;
  approverGroup: ApproverGroup | null;
  namedUserIds: number[] | null;
}> {
  if (params.outcomeType === 'AUTO_REJECT') {
    return {
      requiredAcceptanceCount: null,
      approverGroup: null,
      namedUserIds: null,
    };
  }

  const requiredCount = params.requiredAcceptanceCount ?? 1;
  const group = params.approverGroup;
  if (!group) {
    throw new AppError('Approver group is required', 400, 'VALIDATION_ERROR');
  }

  if (group === 'NAMED_USERS') {
    const uniqueIds = Array.from(new Set(params.namedUserIds ?? []));
    if (uniqueIds.length < requiredCount) {
      throw new AppError(
        'Selected named users must be at least the required acceptance count',
        400,
        'VALIDATION_ERROR',
      );
    }

    const eligibleUsers = await User.findAll({
      where: {
        organisationId,
        id: { [Op.in]: uniqueIds },
        isActive: true,
        role: { [Op.in]: ['ADMIN', 'CLINICIAN'] },
      },
      transaction,
    });

    if (eligibleUsers.length !== uniqueIds.length) {
      throw new AppError(
        'All named approvers must be active Clinician or Admin users in your organisation',
        400,
        'INVALID_NAMED_APPROVERS',
      );
    }

    return {
      requiredAcceptanceCount: requiredCount,
      approverGroup: group,
      namedUserIds: uniqueIds,
    };
  }

  const requiredRole = group === 'ALL_CLINICIANS' ? 'CLINICIAN' : 'ADMIN';
  const availableCount = await User.count({
    where: {
      organisationId,
      role: requiredRole,
      isActive: true,
    },
    transaction,
  });

  if (availableCount < requiredCount) {
    throw new AppError(
      `Organisation currently has only ${String(availableCount)} active ${requiredRole} user(s); required acceptance count ${String(requiredCount)} is not achievable`,
      400,
      'UNACHIEVABLE_ACCEPTANCE_COUNT',
    );
  }

  return {
    requiredAcceptanceCount: requiredCount,
    approverGroup: group,
    namedUserIds: null,
  };
}

export async function listOrganisationTriageRules(
  organisationId: number,
): Promise<TriageRuleDto[]> {
  const rules = await TriageRule.findAll({
    where: {
      organisationId,
      isArchived: false,
    },
    include: [{ model: TriageRuleCondition, as: 'conditions', required: false }],
    order: [
      ['sortOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
  });

  return rules.map(toTriageRuleDto);
}

export async function getOrganisationTriageRule(
  organisationId: number,
  ruleId: number,
): Promise<TriageRuleDto> {
  const rule = await TriageRule.findOne({
    where: {
      id: ruleId,
      organisationId,
      isArchived: false,
    },
    include: [{ model: TriageRuleCondition, as: 'conditions', required: false }],
  });

  if (!rule) {
    throw new AppError('Triage rule not found', 404, 'TRIAGE_RULE_NOT_FOUND');
  }

  return toTriageRuleDto(rule);
}

export async function createOrganisationTriageRule(
  organisationId: number,
  actorUserId: number,
  input: CreateTriageRuleInput,
): Promise<TriageRuleDto> {
  const createdRuleId = await sequelize.transaction(async (transaction) => {
    const validatedOutcome = await validateApproverConfiguration(
      organisationId,
      {
        outcomeType: input.outcomeType,
        requiredAcceptanceCount: input.requiredAcceptanceCount,
        approverGroup: input.approverGroup,
        namedUserIds: input.namedUserIds,
      },
      transaction,
    );

    const maxSort = await TriageRule.max<number, TriageRule>('sortOrder', {
      where: { organisationId, isArchived: false },
      transaction,
    });

    const nextSortOrder = Number.isFinite(maxSort) ? maxSort + 1 : 0;

    const rule = await TriageRule.create(
      {
        organisationId,
        name: input.name,
        description: input.description ?? null,
        isEnabled: input.isEnabled,
        isArchived: false,
        sortOrder: nextSortOrder,
        conditionCombinator: input.conditionCombinator,
        outcomeType: input.outcomeType,
        requiredAcceptanceCount: validatedOutcome.requiredAcceptanceCount,
        approverGroup: validatedOutcome.approverGroup,
        namedUserIds: validatedOutcome.namedUserIds,
        priority: input.priority,
        autoRejectReason:
          input.outcomeType === 'AUTO_REJECT' ? (input.autoRejectReason ?? null) : null,
        createdByUserId: actorUserId,
        updatedByUserId: actorUserId,
      },
      { transaction },
    );

    await TriageRuleCondition.bulkCreate(
      input.conditions.map((condition, index) => ({
        triageRuleId: rule.id,
        organisationId,
        field: condition.field,
        operator: condition.operator,
        value: condition.value,
        sortOrder: index,
      })),
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'TRIAGE_RULE',
        entityId: rule.id,
        action: 'CREATED',
        afterData: {
          name: rule.name,
          isEnabled: rule.isEnabled,
          outcomeType: rule.outcomeType,
          priority: rule.priority,
        },
      },
      transaction,
    );

    return rule.id;
  });

  return getOrganisationTriageRule(organisationId, createdRuleId);
}

export async function updateOrganisationTriageRule(
  organisationId: number,
  actorUserId: number,
  ruleId: number,
  input: UpdateTriageRuleInput,
): Promise<TriageRuleDto> {
  await sequelize.transaction(async (transaction) => {
    const rule = await TriageRule.findOne({
      where: { id: ruleId, organisationId, isArchived: false },
      transaction,
    });

    if (!rule) {
      throw new AppError('Triage rule not found', 404, 'TRIAGE_RULE_NOT_FOUND');
    }

    const nextOutcomeType = input.outcomeType ?? rule.outcomeType;
    const nextRequiredCount =
      input.requiredAcceptanceCount !== undefined
        ? input.requiredAcceptanceCount
        : rule.requiredAcceptanceCount;
    const nextApproverGroup =
      input.approverGroup !== undefined ? input.approverGroup : rule.approverGroup;
    const nextNamedUsers =
      input.namedUserIds !== undefined ? input.namedUserIds : rule.namedUserIds;
    const nextAutoRejectReason =
      input.autoRejectReason !== undefined ? input.autoRejectReason : rule.autoRejectReason;

    if (nextOutcomeType === 'AUTO_REJECT' && !nextAutoRejectReason?.trim()) {
      throw new AppError(
        'A rejection reason is required for automatic rejection rules',
        400,
        'VALIDATION_ERROR',
      );
    }

    const beforeRuleState = {
      name: rule.name,
      isEnabled: rule.isEnabled,
      outcomeType: rule.outcomeType,
      priority: rule.priority,
    };

    const validatedOutcome = await validateApproverConfiguration(
      organisationId,
      {
        outcomeType: nextOutcomeType,
        requiredAcceptanceCount: nextRequiredCount,
        approverGroup: nextApproverGroup,
        namedUserIds: nextNamedUsers,
      },
      transaction,
    );

    await rule.update(
      {
        name: input.name ?? rule.name,
        description: input.description !== undefined ? input.description : rule.description,
        isEnabled: input.isEnabled !== undefined ? input.isEnabled : rule.isEnabled,
        conditionCombinator: input.conditionCombinator ?? rule.conditionCombinator,
        outcomeType: nextOutcomeType,
        requiredAcceptanceCount: validatedOutcome.requiredAcceptanceCount,
        approverGroup: validatedOutcome.approverGroup,
        namedUserIds: validatedOutcome.namedUserIds,
        priority: input.priority ?? rule.priority,
        autoRejectReason: nextOutcomeType === 'AUTO_REJECT' ? (nextAutoRejectReason ?? null) : null,
        updatedByUserId: actorUserId,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'TRIAGE_RULE',
        entityId: rule.id,
        action: 'UPDATED',
        beforeData: beforeRuleState,
        afterData: {
          name: rule.name,
          isEnabled: rule.isEnabled,
          outcomeType: rule.outcomeType,
          priority: rule.priority,
        },
      },
      transaction,
    );

    if (input.conditions) {
      await TriageRuleCondition.destroy({
        where: { triageRuleId: rule.id, organisationId },
        transaction,
      });

      await TriageRuleCondition.bulkCreate(
        input.conditions.map((condition, index) => ({
          triageRuleId: rule.id,
          organisationId,
          field: condition.field,
          operator: condition.operator,
          value: condition.value,
          sortOrder: index,
        })),
        { transaction },
      );
    }
  });

  return getOrganisationTriageRule(organisationId, ruleId);
}

export async function updateOrganisationTriageRuleStatus(
  organisationId: number,
  actorUserId: number,
  ruleId: number,
  isEnabled: boolean,
): Promise<TriageRuleDto> {
  await sequelize.transaction(async (transaction) => {
    const rule = await TriageRule.findOne({
      where: { id: ruleId, organisationId, isArchived: false },
      transaction,
    });

    if (!rule) {
      throw new AppError('Triage rule not found', 404, 'TRIAGE_RULE_NOT_FOUND');
    }

    const previousEnabled = rule.isEnabled;
    await rule.update({ isEnabled, updatedByUserId: actorUserId }, { transaction });

    await recordAuditLog(
      {
        organisationId,
        actor: { actorType: 'USER', actorUserId },
        entityType: 'TRIAGE_RULE',
        entityId: rule.id,
        action: isEnabled ? 'ENABLED' : 'DISABLED',
        beforeData: { isEnabled: previousEnabled },
        afterData: { isEnabled },
      },
      transaction,
    );
  });

  return getOrganisationTriageRule(organisationId, ruleId);
}

export async function reorderOrganisationTriageRules(
  organisationId: number,
  actorUserId: number,
  ruleIds: number[],
): Promise<TriageRuleDto[]> {
  const uniqueIds = Array.from(new Set(ruleIds));
  if (uniqueIds.length !== ruleIds.length) {
    throw new AppError('Duplicate rule IDs in reorder payload', 400, 'VALIDATION_ERROR');
  }

  await sequelize.transaction(async (transaction) => {
    const existingRules = await TriageRule.findAll({
      where: { organisationId, isArchived: false },
      transaction,
    });

    if (existingRules.length !== uniqueIds.length) {
      throw new AppError(
        'Reorder payload must include all active organisation rules',
        400,
        'VALIDATION_ERROR',
      );
    }

    const existingSet = new Set(existingRules.map((r) => r.id));
    for (const id of uniqueIds) {
      if (!existingSet.has(id)) {
        throw new AppError('One or more triage rules were not found', 404, 'TRIAGE_RULE_NOT_FOUND');
      }
    }

    for (let index = 0; index < uniqueIds.length; index += 1) {
      await TriageRule.update(
        { sortOrder: index, updatedByUserId: actorUserId },
        { where: { id: uniqueIds[index], organisationId }, transaction },
      );
    }

    if (uniqueIds[0]) {
      await recordAuditLog(
        {
          organisationId,
          actor: { actorType: 'USER', actorUserId },
          entityType: 'TRIAGE_RULE',
          entityId: uniqueIds[0],
          action: 'REORDERED',
          afterData: { ruleIds: uniqueIds },
        },
        transaction,
      );
    }
  });

  return listOrganisationTriageRules(organisationId);
}

export async function deleteOrganisationTriageRule(
  organisationId: number,
  ruleId: number,
  actorUserId?: number,
): Promise<{ archived: boolean }> {
  return sequelize.transaction(async (transaction) => {
    const rule = await TriageRule.findOne({
      where: { id: ruleId, organisationId, isArchived: false },
      transaction,
    });

    if (!rule) {
      throw new AppError('Triage rule not found', 404, 'TRIAGE_RULE_NOT_FOUND');
    }

    const beforeData = { name: rule.name, isEnabled: rule.isEnabled };

    const [usedInReferrals, usedInEvaluations] = await Promise.all([
      Referral.count({ where: { organisationId, appliedTriageRuleId: ruleId }, transaction }),
      TriageEvaluation.count({ where: { organisationId, appliedRuleId: ruleId }, transaction }),
    ]);

    const actor = actorUserId
      ? { actorType: 'USER' as const, actorUserId }
      : { actorType: 'SYSTEM' as const };

    if (usedInReferrals > 0 || usedInEvaluations > 0) {
      await rule.update({ isArchived: true, isEnabled: false }, { transaction });
      await recordAuditLog(
        {
          organisationId,
          actor,
          entityType: 'TRIAGE_RULE',
          entityId: rule.id,
          action: 'ARCHIVED',
          beforeData,
          afterData: { isArchived: true, isEnabled: false },
        },
        transaction,
      );
      return { archived: true };
    }

    await rule.destroy({ transaction });
    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'TRIAGE_RULE',
        entityId: rule.id,
        action: 'DELETED',
        beforeData,
      },
      transaction,
    );
    return { archived: false };
  });
}
