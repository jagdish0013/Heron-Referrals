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

import type { WebhookEvent } from './webhookEvent.model.js';
import type { WebhookSubscription } from './webhookSubscription.model.js';

export const WEBHOOK_DELIVERY_STATUSES = ['PENDING', 'DELIVERED', 'FAILED', 'DEAD_LETTER'] as const;
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

export class WebhookDelivery extends Model<
  InferAttributes<WebhookDelivery>,
  InferCreationAttributes<WebhookDelivery>
> {
  declare id: CreationOptional<number>;
  declare deliveryUuid: CreationOptional<string>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare webhookEventId: ForeignKey<WebhookEvent['id']>;
  declare webhookSubscriptionId: ForeignKey<WebhookSubscription['id']>;
  declare status: CreationOptional<WebhookDeliveryStatus>;
  declare attemptCount: CreationOptional<number>;
  declare maxAttempts: CreationOptional<number>;
  declare nextRetryAt: CreationOptional<Date | null>;
  declare lastAttemptAt: CreationOptional<Date | null>;
  declare deliveredAt: CreationOptional<Date | null>;
  declare responseStatusCode: CreationOptional<number | null>;
  declare errorSummary: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare event?: NonAttribute<WebhookEvent>;
  declare subscription?: NonAttribute<WebhookSubscription>;
}

WebhookDelivery.init(
  {
    id: bigIntPrimaryKey(),
    deliveryUuid: {
      type: DataTypes.UUID,
      allowNull: false,
      defaultValue: DataTypes.UUIDV4,
    },
    organisationId: bigIntForeignKey('organisationId'),
    webhookEventId: bigIntForeignKey('webhookEventId'),
    webhookSubscriptionId: bigIntForeignKey('webhookSubscriptionId'),
    status: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: {
        isIn: [WEBHOOK_DELIVERY_STATUSES],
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
      defaultValue: 5,
    },
    nextRetryAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    lastAttemptAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    deliveredAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    responseStatusCode: {
      type: DataTypes.INTEGER,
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
    tableName: 'webhook_deliveries',
    modelName: 'WebhookDelivery',
  },
);
