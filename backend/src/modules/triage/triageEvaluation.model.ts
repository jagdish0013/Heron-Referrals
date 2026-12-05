import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
} from 'sequelize';

import {
  bigIntForeignKey,
  bigIntNullableForeignKey,
  bigIntPrimaryKey,
} from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { Organisation } from '../organisations/organisation.model.js';
import type { Referral } from '../referrals/referral.model.js';
import type { TriagePriority } from '../referrals/referral.types.js';
import type {
  ApproverGroup,
  RuleCombinator,
  RuleConditionField,
  RuleConditionValue,
  RuleOperator,
  RuleOutcomeType,
} from '../rules/triageRule.types.js';
import type { User } from '../users/user.model.js';

export interface TriageRuleSnapshot {
  ruleId: number | null;
  name: string;
  conditionCombinator: RuleCombinator;
  conditions: Array<{
    field: RuleConditionField;
    operator: RuleOperator;
    value: RuleConditionValue;
  }>;
  outcomeType: RuleOutcomeType;
  requiredAcceptanceCount: number | null;
  approverGroup: ApproverGroup | null;
  namedUserIds: number[] | null;
  priority: TriagePriority;
  autoRejectReason: string | null;
}

export interface EvaluatedReferralSnapshot {
  urgency: string | null;
  specialty: string | null;
  referringPractice: string | null;
  patientDateOfBirth: string;
  patientAgeYears: number;
}

export class TriageEvaluation extends Model<
  InferAttributes<TriageEvaluation>,
  InferCreationAttributes<TriageEvaluation>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare triageCycle: number;
  declare submittedByUserId: ForeignKey<User['id']>;
  declare submittedAt: Date;
  declare evaluatedAgeYears: number | null;
  declare organisationTimezone: string;
  declare appliedRuleId: number | null;
  declare isDefaultRule: boolean;
  declare ruleSnapshot: TriageRuleSnapshot;
  declare evaluatedReferralSnapshot: EvaluatedReferralSnapshot;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

TriageEvaluation.init(
  {
    id: bigIntPrimaryKey(),
    referralId: bigIntForeignKey('referralId'),
    organisationId: bigIntForeignKey('organisationId'),
    triageCycle: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    submittedByUserId: bigIntForeignKey('submittedByUserId'),
    submittedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    evaluatedAgeYears: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    organisationTimezone: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    appliedRuleId: bigIntNullableForeignKey('appliedRuleId'),
    isDefaultRule: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    ruleSnapshot: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    evaluatedReferralSnapshot: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'triage_evaluations',
    modelName: 'TriageEvaluation',
  },
);
