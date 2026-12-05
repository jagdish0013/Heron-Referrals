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
import type { User } from '../users/user.model.js';

export const WEBHOOK_EVENT_TYPES = [
  'referral.status_changed',
  'referral.triaged',
  'referral.booked',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export class WebhookSubscription extends Model<
  InferAttributes<WebhookSubscription>,
  InferCreationAttributes<WebhookSubscription>
> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare name: string;
  declare targetUrl: string;
  declare events: WebhookEventType[];
  declare isEnabled: CreationOptional<boolean>;
  declare signingSecretEncrypted: string;
  declare createdByUserId: ForeignKey<User['id']>;
  declare lastDeliveryAt: CreationOptional<Date | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare createdBy?: NonAttribute<User>;
}

WebhookSubscription.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    targetUrl: {
      type: DataTypes.STRING(512),
      allowNull: false,
    },
    events: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    isEnabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    signingSecretEncrypted: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    createdByUserId: bigIntForeignKey('createdByUserId'),
    lastDeliveryAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'webhook_subscriptions',
    modelName: 'WebhookSubscription',
  },
);
