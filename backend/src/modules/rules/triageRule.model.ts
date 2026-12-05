import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from 'sequelize';

import {
  bigIntForeignKey,
  bigIntPrimaryKey,
  parseSafeDbIntegerArray,
} from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { Organisation } from '../organisations/organisation.model.js';
import type { TriagePriority } from '../referrals/referral.types.js';
import type { User } from '../users/user.model.js';

import type { ApproverGroup, RuleCombinator, RuleOutcomeType } from './triageRule.types.js';
import type { TriageRuleCondition } from './triageRuleCondition.model.js';

export class TriageRule extends Model<
  InferAttributes<TriageRule>,
  InferCreationAttributes<TriageRule>
> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare name: string;
  declare description: CreationOptional<string | null>;
  declare isEnabled: CreationOptional<boolean>;
  declare isArchived: CreationOptional<boolean>;
  declare sortOrder: CreationOptional<number>;
  declare conditionCombinator: RuleCombinator;
  declare outcomeType: RuleOutcomeType;
  declare requiredAcceptanceCount: CreationOptional<number | null>;
  declare approverGroup: CreationOptional<ApproverGroup | null>;
  declare namedUserIds: CreationOptional<number[] | null>;
  declare priority: CreationOptional<TriagePriority>;
  declare autoRejectReason: CreationOptional<string | null>;
  declare createdByUserId: ForeignKey<User['id']>;
  declare updatedByUserId: ForeignKey<User['id']>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare conditions?: NonAttribute<TriageRuleCondition[]>;
}

TriageRule.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    name: {
      type: DataTypes.STRING(150),
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    isEnabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    isArchived: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    conditionCombinator: {
      type: DataTypes.STRING(8),
      allowNull: false,
    },
    outcomeType: {
      type: DataTypes.STRING(32),
      allowNull: false,
    },
    requiredAcceptanceCount: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    approverGroup: {
      type: DataTypes.STRING(32),
      allowNull: true,
    },
    namedUserIds: {
      type: DataTypes.JSONB,
      allowNull: true,
      get(this: Model): number[] | null {
        return parseSafeDbIntegerArray(this.getDataValue('namedUserIds'), 'namedUserIds');
      },
    },
    priority: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: 'NORMAL',
    },
    autoRejectReason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    createdByUserId: bigIntForeignKey('createdByUserId'),
    updatedByUserId: bigIntForeignKey('updatedByUserId'),
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'triage_rules',
    modelName: 'TriageRule',
  },
);
