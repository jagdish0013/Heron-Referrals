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
import type { User } from '../users/user.model.js';

export class Patient extends Model<InferAttributes<Patient>, InferCreationAttributes<Patient>> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare fullName: string;
  declare normalizedFullName: string;
  declare dateOfBirth: string;
  declare mrn: CreationOptional<string | null>;
  declare createdByUserId: ForeignKey<User['id']>;
  declare updatedByUserId: ForeignKey<User['id']>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

Patient.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    fullName: {
      type: DataTypes.STRING(200),
      allowNull: false,
    },
    normalizedFullName: {
      type: DataTypes.STRING(200),
      allowNull: false,
    },
    dateOfBirth: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    mrn: {
      type: DataTypes.STRING(80),
      allowNull: true,
    },
    createdByUserId: bigIntForeignKey('createdByUserId'),
    updatedByUserId: bigIntForeignKey('updatedByUserId'),
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'patients',
    modelName: 'Patient',
  },
);
