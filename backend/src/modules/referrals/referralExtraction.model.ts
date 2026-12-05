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

import type { Referral } from './referral.model.js';
import type { ExtractedReferralFields, ManualCorrections } from './referral.types.js';

export class ReferralExtraction extends Model<
  InferAttributes<ReferralExtraction>,
  InferCreationAttributes<ReferralExtraction>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare rawTextLength: CreationOptional<number>;
  declare extractedFields: ExtractedReferralFields;
  declare manualCorrections: CreationOptional<ManualCorrections | null>;
  declare correctedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare correctedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ReferralExtraction.init(
  {
    id: bigIntPrimaryKey(),
    referralId: {
      ...bigIntForeignKey('referralId'),
      unique: true,
    },
    organisationId: bigIntForeignKey('organisationId'),
    rawTextLength: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    extractedFields: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    manualCorrections: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    correctedByUserId: bigIntNullableForeignKey('correctedByUserId'),
    correctedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'referral_extractions',
    modelName: 'ReferralExtraction',
  },
);
