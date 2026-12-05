import {
  DataTypes,
  Model,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from 'sequelize';

import { bigIntForeignKey, bigIntPrimaryKey } from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { Organisation } from '../organisations/organisation.model.js';
import type { Referral } from '../referrals/referral.model.js';
import type { User } from '../users/user.model.js';

export const TRIAGE_DECISIONS = ['ACCEPT', 'REJECT', 'ON_HOLD'] as const;
export type TriageDecisionType = (typeof TRIAGE_DECISIONS)[number];

export class TriageDecision extends Model<
  InferAttributes<TriageDecision>,
  InferCreationAttributes<TriageDecision>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare triageCycle: number;
  declare userId: ForeignKey<User['id']>;
  declare decision: TriageDecisionType;
  declare reason: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
}

TriageDecision.init(
  {
    id: bigIntPrimaryKey(),
    referralId: bigIntForeignKey('referralId'),
    organisationId: bigIntForeignKey('organisationId'),
    triageCycle: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    userId: bigIntForeignKey('userId'),
    decision: {
      type: DataTypes.STRING(24),
      allowNull: false,
    },
    reason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'triage_decisions',
    modelName: 'TriageDecision',
  },
);
