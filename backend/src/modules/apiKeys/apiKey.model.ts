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
import type { Organisation } from '../organisations/organisation.model.js';
import type { User } from '../users/user.model.js';

export const API_KEY_PERMISSIONS = ['READ_ONLY', 'READ_WRITE'] as const;
export type ApiKeyPermission = (typeof API_KEY_PERMISSIONS)[number];

export class ApiKey extends Model<InferAttributes<ApiKey>, InferCreationAttributes<ApiKey>> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare name: string;
  declare keyPrefix: string;
  declare keyHash: string;
  declare permission: ApiKeyPermission;
  declare createdByUserId: ForeignKey<User['id']>;
  declare lastUsedAt: CreationOptional<Date | null>;
  declare expiresAt: CreationOptional<Date | null>;
  declare revokedAt: CreationOptional<Date | null>;
  declare revokedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare createdBy?: NonAttribute<User>;
  declare revokedBy?: NonAttribute<User | null>;
  declare organisation?: NonAttribute<Organisation>;
}

ApiKey.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    keyPrefix: {
      type: DataTypes.STRING(32),
      allowNull: false,
    },
    keyHash: {
      type: DataTypes.STRING(128),
      allowNull: false,
      unique: true,
    },
    permission: {
      type: DataTypes.STRING(24),
      allowNull: false,
      validate: {
        isIn: [API_KEY_PERMISSIONS],
      },
    },
    createdByUserId: bigIntForeignKey('createdByUserId'),
    lastUsedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    revokedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    revokedByUserId: bigIntNullableForeignKey('revokedByUserId'),
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'api_keys',
    modelName: 'ApiKey',
  },
);
