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

export const AUDIT_ACTOR_TYPES = ['USER', 'API_KEY', 'SYSTEM'] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export const AUDIT_ENTITY_TYPES = [
  'REFERRAL',
  'PATIENT',
  'TRIAGE_RULE',
  'API_KEY',
  'WEBHOOK',
  'TRIAGE_NOTE',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export class AuditLog extends Model<InferAttributes<AuditLog>, InferCreationAttributes<AuditLog>> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare actorUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare actorApiKeyId: CreationOptional<ForeignKey<ApiKey['id']> | null>;
  declare actorType: AuditActorType;
  declare entityType: AuditEntityType;
  declare entityId: number;
  declare action: string;
  declare beforeData: CreationOptional<Record<string, unknown> | null>;
  declare afterData: CreationOptional<Record<string, unknown> | null>;
  declare metadata: CreationOptional<Record<string, unknown> | null>;
  declare ipAddress: CreationOptional<string | null>;
  declare userAgent: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;

  declare actorUser?: NonAttribute<User | null>;
  declare actorApiKey?: NonAttribute<ApiKey | null>;
}

AuditLog.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    actorUserId: bigIntNullableForeignKey('actorUserId'),
    actorApiKeyId: bigIntNullableForeignKey('actorApiKeyId'),
    actorType: {
      type: DataTypes.STRING(16),
      allowNull: false,
      validate: {
        isIn: [AUDIT_ACTOR_TYPES],
      },
    },
    entityType: {
      type: DataTypes.STRING(40),
      allowNull: false,
    },
    entityId: bigIntForeignKey('entityId'),
    action: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    beforeData: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    afterData: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    ipAddress: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    userAgent: {
      type: DataTypes.STRING(512),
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
    tableName: 'audit_logs',
    modelName: 'AuditLog',
    updatedAt: false,
    hooks: {
      beforeUpdate: () => {
        throw new Error('AuditLog records are immutable and cannot be updated');
      },
      beforeBulkUpdate: () => {
        throw new Error('AuditLog records are immutable and cannot be updated');
      },
      beforeDestroy: () => {
        throw new Error('AuditLog records are immutable and cannot be deleted');
      },
      beforeBulkDestroy: () => {
        throw new Error('AuditLog records are immutable and cannot be deleted');
      },
    },
  },
);
