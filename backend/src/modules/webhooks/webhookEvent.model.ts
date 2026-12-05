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
import type { Referral } from '../referrals/referral.model.js';

import type { WebhookEventType } from './webhookSubscription.model.js';

export interface WebhookEventPayloadData {
  eventId: number;
  eventType: WebhookEventType;
  occurredAt: string;
  organisationId: number;
  referralId: number;
  referenceNumber: string;
  data: Record<string, unknown>;
}

export class WebhookEvent extends Model<
  InferAttributes<WebhookEvent>,
  InferCreationAttributes<WebhookEvent>
> {
  declare id: CreationOptional<number>;
  declare organisationId: ForeignKey<Organisation['id']>;
  declare referralId: ForeignKey<Referral['id']>;
  declare eventType: WebhookEventType;
  declare payload: WebhookEventPayloadData;
  declare dedupeKey: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
}

WebhookEvent.init(
  {
    id: bigIntPrimaryKey(),
    organisationId: bigIntForeignKey('organisationId'),
    referralId: bigIntForeignKey('referralId'),
    eventType: {
      type: DataTypes.STRING(48),
      allowNull: false,
    },
    payload: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    dedupeKey: {
      type: DataTypes.STRING(128),
      allowNull: true,
    },
    createdAt: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    sequelize,
    tableName: 'webhook_events',
    modelName: 'WebhookEvent',
    updatedAt: false,
  },
);
