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
import type { User } from '../users/user.model.js';

export class RefreshToken extends Model<
  InferAttributes<RefreshToken>,
  InferCreationAttributes<RefreshToken>
> {
  declare id: CreationOptional<number>;
  declare userId: ForeignKey<User['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare tokenHash: string;
  declare expiresAt: Date;
  declare revokedAt: CreationOptional<Date | null>;
  declare replacedByTokenId: CreationOptional<number | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

RefreshToken.init(
  {
    id: bigIntPrimaryKey(),
    userId: bigIntForeignKey('userId'),
    organisationId: bigIntForeignKey('organisationId'),
    tokenHash: {
      type: DataTypes.STRING(128),
      allowNull: false,
      unique: true,
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    revokedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    replacedByTokenId: bigIntNullableForeignKey('replacedByTokenId'),
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'refresh_tokens',
    modelName: 'RefreshToken',
  },
);
