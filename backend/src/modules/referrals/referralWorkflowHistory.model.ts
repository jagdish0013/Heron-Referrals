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
  bigIntNullableForeignKey,
  bigIntPrimaryKey,
} from '../../common/identifiers.js';
import { sequelize } from '../../database/index.js';
import type { ApiKey } from '../apiKeys/apiKey.model.js';
import type { Organisation } from '../organisations/organisation.model.js';
import type { User } from '../users/user.model.js';

import type { Referral } from './referral.model.js';
import type { ReferralState, WorkflowActionType } from './referral.types.js';

export class ReferralWorkflowHistory extends Model<
  InferAttributes<ReferralWorkflowHistory>,
  InferCreationAttributes<ReferralWorkflowHistory>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare previousState: ReferralState | null;
  declare newState: ReferralState;
  declare actionType: WorkflowActionType;
  declare actorUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare actorApiKeyId: CreationOptional<ForeignKey<ApiKey['id']> | null>;
  declare comment: CreationOptional<string | null>;
  declare triageCycle: CreationOptional<number | null>;
  declare triageRuleId: CreationOptional<number | null>;
  declare bookingId: CreationOptional<number | null>;
  declare metadata: CreationOptional<Record<string, unknown> | null>;
  declare createdAt: CreationOptional<Date>;

  declare actor?: NonAttribute<User | null>;
  declare actorApiKey?: NonAttribute<ApiKey | null>;
}

ReferralWorkflowHistory.init(
  {
    id: bigIntPrimaryKey(),
    referralId: bigIntForeignKey('referralId'),
    organisationId: bigIntForeignKey('organisationId'),
    previousState: {
      type: DataTypes.STRING(32),
      allowNull: true,
    },
    newState: {
      type: DataTypes.STRING(32),
      allowNull: false,
    },
    actionType: {
      type: DataTypes.STRING(48),
      allowNull: false,
    },
    actorUserId: bigIntNullableForeignKey('actorUserId'),
    actorApiKeyId: bigIntNullableForeignKey('actorApiKeyId'),
    comment: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    triageCycle: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    triageRuleId: bigIntNullableForeignKey('triageRuleId'),
    bookingId: bigIntNullableForeignKey('bookingId'),
    metadata: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    tableName: 'referral_workflow_history',
    modelName: 'ReferralWorkflowHistory',
    updatedAt: false,
  },
);
