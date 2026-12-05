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

export class ReferralBooking extends Model<
  InferAttributes<ReferralBooking>,
  InferCreationAttributes<ReferralBooking>
> {
  declare id: CreationOptional<number>;
  declare referralId: ForeignKey<Referral['id']>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare appointmentAt: Date;
  declare appointmentReference: CreationOptional<string | null>;
  declare bookedByUserId: ForeignKey<User['id']>;
  declare bookedAt: Date;
  declare isRebooking: CreationOptional<boolean>;
  declare isLate: CreationOptional<boolean>;
  declare previousBookingId: CreationOptional<number | null>;
  declare previousAppointmentAt: CreationOptional<Date | null>;
  declare previousAppointmentReference: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare bookedByUser?: NonAttribute<User>;
}

ReferralBooking.init(
  {
    id: bigIntPrimaryKey(),
    referralId: bigIntForeignKey('referralId'),
    organisationId: bigIntForeignKey('organisationId'),
    appointmentAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    appointmentReference: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    bookedByUserId: bigIntForeignKey('bookedByUserId'),
    bookedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    isRebooking: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    isLate: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    previousBookingId: bigIntNullableForeignKey('previousBookingId'),
    previousAppointmentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    previousAppointmentReference: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'referral_bookings',
    modelName: 'ReferralBooking',
  },
);
