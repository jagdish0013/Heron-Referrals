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
import type { Referral } from '../referrals/referral.model.js';
import type { User } from '../users/user.model.js';

export const ASSIGNMENT_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'ON_HOLD',
  'REASSIGNED_OUT',
  'SUPERSEDED',
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export class TriageAssignment extends Model<
  InferAttributes<TriageAssignment>,
  InferCreationAttributes<TriageAssignment>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare triageCycle: number;
  declare userId: ForeignKey<User['id']>;
  declare status: CreationOptional<AssignmentStatus>;
  declare assignedByUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare reassignedAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare user?: NonAttribute<User>;
}

TriageAssignment.init(
  {
    id: bigIntPrimaryKey(),
    referralId: bigIntForeignKey('referralId'),
    organisationId: bigIntForeignKey('organisationId'),
    triageCycle: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    userId: bigIntForeignKey('userId'),
    status: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    assignedByUserId: bigIntNullableForeignKey('assignedByUserId'),
    reassignedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'triage_assignments',
    modelName: 'TriageAssignment',
  },
);
