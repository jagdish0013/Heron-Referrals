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
import type { Referral } from '../referrals/referral.model.js';
import type { User } from '../users/user.model.js';

export const EMAIL_NOTIFICATION_TYPES = [
  'TRIAGE_ASSIGNMENT',
  'REFERRAL_REJECTED',
  'REFERRAL_ON_HOLD',
  'URGENT_DEADLINE_PASSED',
] as const;
export type EmailNotificationType = (typeof EMAIL_NOTIFICATION_TYPES)[number];

export const EMAIL_NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const;
export type EmailNotificationStatus = (typeof EMAIL_NOTIFICATION_STATUSES)[number];

export class EmailNotification extends Model<
  InferAttributes<EmailNotification>,
  InferCreationAttributes<EmailNotification>
> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare referralId: CreationOptional<ForeignKey<Referral['id']> | null>;
  declare recipientUserId: CreationOptional<ForeignKey<User['id']> | null>;
  declare recipientEmail: string;
  declare notificationType: EmailNotificationType;
  declare dedupeKey: string;
  declare subject: string;
  declare templateData: Record<string, unknown>;
  declare status: CreationOptional<EmailNotificationStatus>;
  declare attemptCount: CreationOptional<number>;
  declare maxAttempts: CreationOptional<number>;
  declare nextRetryAt: CreationOptional<Date | null>;
  declare lastAttemptAt: CreationOptional<Date | null>;
  declare sentAt: CreationOptional<Date | null>;
  declare errorSummary: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

EmailNotification.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    referralId: bigIntNullableForeignKey('referralId'),
    recipientUserId: bigIntNullableForeignKey('recipientUserId'),
    recipientEmail: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    notificationType: {
      type: DataTypes.STRING(48),
      allowNull: false,
      validate: {
        isIn: [EMAIL_NOTIFICATION_TYPES],
      },
    },
    dedupeKey: {
      type: DataTypes.STRING(160),
      allowNull: false,
    },
    subject: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    templateData: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    status: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: {
        isIn: [EMAIL_NOTIFICATION_STATUSES],
      },
    },
    attemptCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    maxAttempts: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 4,
    },
    nextRetryAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    lastAttemptAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    sentAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    errorSummary: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'email_notifications',
    modelName: 'EmailNotification',
  },
);
