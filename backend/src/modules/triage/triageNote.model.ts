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

export class TriageNote extends Model<
  InferAttributes<TriageNote>,
  InferCreationAttributes<TriageNote>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare authorUserId: ForeignKey<User['id']>;
  declare triageCycle: CreationOptional<number>;
  declare content: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare author?: NonAttribute<User>;
}

TriageNote.init(
  {
    id: bigIntPrimaryKey(),
    referralId: bigIntForeignKey('referralId'),
    organisationId: bigIntForeignKey('organisationId'),
    authorUserId: bigIntForeignKey('authorUserId'),
    triageCycle: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'triage_notes',
    modelName: 'TriageNote',
  },
);
