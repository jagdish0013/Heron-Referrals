import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
} from 'sequelize';

import { bigIntForeignKey, bigIntPrimaryKey } from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { Organisation } from '../organisations/organisation.model.js';

import type { TriageRule } from './triageRule.model.js';
import type { RuleConditionField, RuleConditionValue, RuleOperator } from './triageRule.types.js';

export class TriageRuleCondition extends Model<
  InferAttributes<TriageRuleCondition>,
  InferCreationAttributes<TriageRuleCondition>
> {
  declare id: CreationOptional<number>;
  declare triageRuleId: ForeignKey<TriageRule['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare field: RuleConditionField;
  declare operator: RuleOperator;
  declare value: RuleConditionValue;
  declare sortOrder: CreationOptional<number>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

TriageRuleCondition.init(
  {
    id: bigIntPrimaryKey(),
    triageRuleId: bigIntForeignKey('triageRuleId'),
    organisationId: bigIntForeignKey('organisationId'),
    field: {
      type: DataTypes.STRING(32),
      allowNull: false,
    },
    operator: {
      type: DataTypes.STRING(24),
      allowNull: false,
    },
    value: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'triage_rule_conditions',
    modelName: 'TriageRuleCondition',
  },
);
