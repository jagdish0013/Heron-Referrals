import { Op, type Transaction, type WhereOptions } from 'sequelize';

import { AppError } from '../../common/errors.js';
import { env } from '../../config/env.js';
import { sequelize } from '../../database/index.js';
import { WebhookDelivery, WebhookEvent, WebhookSubscription } from '../../database/models.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';

import { type DnsLookupFn, validateWebhookDestinationUrl } from './ssrfGuard.js';
import {
  computeWebhookSignature,
  decryptSigningSecret,
  encryptSigningSecret,
  generateWebhookSigningSecret,
} from './webhookCrypto.js';
import type { WebhookDeliveryStatus } from './webhookDelivery.model.js';
import type { WebhookEventPayloadData } from './webhookEvent.model.js';
import { enqueueWebhookDelivery } from './webhookQueue.js';
import type { WebhookEventType } from './webhookSubscription.model.js';

export interface WebhookSubscriptionDto {
  id: number;
  organisationId: number;
  name: string;
  targetUrl: string;
  events: WebhookEventType[];
  isEnabled: boolean;
  lastDeliveryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWebhookResult {
  webhook: WebhookSubscriptionDto;
  signingSecret: string;
}

export interface WebhookDeliveryDto {
  id: number;
  organisationId: number;
  webhookEventId: number;
  webhookSubscriptionId: number;
  subscriptionName: string | null;
  eventType: WebhookEventType | null;
  referralId: number | null;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lastAttemptAt: string | null;
  deliveredAt: string | null;
  responseStatusCode: number | null;
  errorSummary: string | null;
  createdAt: string;
}

function toSubscriptionDto(sub: WebhookSubscription): WebhookSubscriptionDto {
  return {
    id: sub.id,
    organisationId: sub.organisationId,
    name: sub.name,
    targetUrl: sub.targetUrl,
    events: [...sub.events],
    isEnabled: sub.isEnabled,
    lastDeliveryAt: sub.lastDeliveryAt ? sub.lastDeliveryAt.toISOString() : null,
    createdAt: sub.createdAt.toISOString(),
    updatedAt: sub.updatedAt.toISOString(),
  };
}

function toDeliveryDto(delivery: WebhookDelivery): WebhookDeliveryDto {
  return {
    id: delivery.id,
    organisationId: delivery.organisationId,
    webhookEventId: delivery.webhookEventId,
    webhookSubscriptionId: delivery.webhookSubscriptionId,
    subscriptionName: delivery.subscription ? delivery.subscription.name : null,
    eventType: delivery.event ? delivery.event.eventType : null,
    referralId: delivery.event ? delivery.event.referralId : null,
    status: delivery.status,
    attemptCount: delivery.attemptCount,
    maxAttempts: delivery.maxAttempts,
    nextRetryAt: delivery.nextRetryAt ? delivery.nextRetryAt.toISOString() : null,
    lastAttemptAt: delivery.lastAttemptAt ? delivery.lastAttemptAt.toISOString() : null,
    deliveredAt: delivery.deliveredAt ? delivery.deliveredAt.toISOString() : null,
    responseStatusCode: delivery.responseStatusCode,
    errorSummary: delivery.errorSummary,
    createdAt: delivery.createdAt.toISOString(),
  };
}

export async function createWebhookSubscription(
  organisationId: number,
  actor: AuditActorContext & { actorUserId: number },
  input: {
    name: string;
    targetUrl: string;
    events: WebhookEventType[];
    isEnabled: boolean;
  },
  options: { dnsLookup?: DnsLookupFn } = {},
): Promise<CreateWebhookResult> {
  await validateWebhookDestinationUrl(input.targetUrl, {
    dnsLookup: options.dnsLookup,
    allowUnresolvedHostnameInTest: env.NODE_ENV === 'test',
  });

  const uniqueEvents = Array.from(new Set(input.events));
  const plaintextSecret = generateWebhookSigningSecret();
  const encryptedSecret = encryptSigningSecret(plaintextSecret);

  const sub = await sequelize.transaction(async (transaction) => {
    const created = await WebhookSubscription.create(
      {
        organisationId,
        name: input.name.trim(),
        targetUrl: input.targetUrl.trim(),
        events: uniqueEvents,
        isEnabled: input.isEnabled,
        signingSecretEncrypted: encryptedSecret,
        createdByUserId: actor.actorUserId,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'WEBHOOK',
        entityId: created.id,
        action: 'CREATED',
        afterData: {
          name: created.name,
          targetUrl: created.targetUrl,
          events: created.events,
          isEnabled: created.isEnabled,
        },
      },
      transaction,
    );

    return created;
  });

  return {
    webhook: toSubscriptionDto(sub),
    signingSecret: plaintextSecret,
  };
}

export async function listWebhookSubscriptions(
  organisationId: number,
): Promise<WebhookSubscriptionDto[]> {
  const subs = await WebhookSubscription.findAll({
    where: { organisationId },
    order: [['createdAt', 'DESC']],
  });
  return subs.map(toSubscriptionDto);
}

export async function getWebhookSubscriptionById(
  organisationId: number,
  webhookId: number,
): Promise<WebhookSubscriptionDto> {
  const sub = await WebhookSubscription.findOne({
    where: { id: webhookId, organisationId },
  });
  if (!sub) {
    throw new AppError('Webhook subscription not found', 404, 'WEBHOOK_NOT_FOUND');
  }
  return toSubscriptionDto(sub);
}

export async function updateWebhookSubscription(
  organisationId: number,
  webhookId: number,
  actor: AuditActorContext & { actorUserId: number },
  input: {
    name?: string;
    targetUrl?: string;
    events?: WebhookEventType[];
    isEnabled?: boolean;
  },
  options: { dnsLookup?: DnsLookupFn } = {},
): Promise<WebhookSubscriptionDto> {
  if (input.targetUrl !== undefined) {
    await validateWebhookDestinationUrl(input.targetUrl, {
      dnsLookup: options.dnsLookup,
      allowUnresolvedHostnameInTest: env.NODE_ENV === 'test',
    });
  }

  const updated = await sequelize.transaction(async (transaction) => {
    const sub = await WebhookSubscription.findOne({
      where: { id: webhookId, organisationId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!sub) {
      throw new AppError('Webhook subscription not found', 404, 'WEBHOOK_NOT_FOUND');
    }

    const beforeData = {
      name: sub.name,
      targetUrl: sub.targetUrl,
      events: sub.events,
      isEnabled: sub.isEnabled,
    };

    const nextValues = {
      name: input.name !== undefined ? input.name.trim() : sub.name,
      targetUrl: input.targetUrl !== undefined ? input.targetUrl.trim() : sub.targetUrl,
      events: input.events !== undefined ? Array.from(new Set(input.events)) : sub.events,
      isEnabled: input.isEnabled !== undefined ? input.isEnabled : sub.isEnabled,
    };

    await sub.update(nextValues, { transaction });

    const action =
      input.isEnabled !== undefined && input.isEnabled !== beforeData.isEnabled
        ? input.isEnabled
          ? 'ENABLED'
          : 'DISABLED'
        : 'UPDATED';

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'WEBHOOK',
        entityId: sub.id,
        action,
        beforeData,
        afterData: nextValues,
      },
      transaction,
    );

    return sub;
  });

  return toSubscriptionDto(updated);
}

export async function rotateWebhookSigningSecret(
  organisationId: number,
  webhookId: number,
  actor: AuditActorContext & { actorUserId: number },
): Promise<CreateWebhookResult> {
  const plaintextSecret = generateWebhookSigningSecret();
  const encryptedSecret = encryptSigningSecret(plaintextSecret);

  const sub = await sequelize.transaction(async (transaction) => {
    const existing = await WebhookSubscription.findOne({
      where: { id: webhookId, organisationId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!existing) {
      throw new AppError('Webhook subscription not found', 404, 'WEBHOOK_NOT_FOUND');
    }

    await existing.update({ signingSecretEncrypted: encryptedSecret }, { transaction });

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'WEBHOOK',
        entityId: existing.id,
        action: 'SECRET_ROTATED',
        metadata: { rotatedAt: new Date().toISOString() },
      },
      transaction,
    );

    return existing;
  });

  return {
    webhook: toSubscriptionDto(sub),
    signingSecret: plaintextSecret,
  };
}

export async function deleteWebhookSubscription(
  organisationId: number,
  webhookId: number,
  actor: AuditActorContext & { actorUserId: number },
): Promise<void> {
  await sequelize.transaction(async (transaction) => {
    const sub = await WebhookSubscription.findOne({
      where: { id: webhookId, organisationId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!sub) {
      throw new AppError('Webhook subscription not found', 404, 'WEBHOOK_NOT_FOUND');
    }

    const beforeData = {
      name: sub.name,
      targetUrl: sub.targetUrl,
      events: sub.events,
      isEnabled: sub.isEnabled,
    };

    await sub.destroy({ transaction });

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'WEBHOOK',
        entityId: sub.id,
        action: 'DELETED',
        beforeData,
      },
      transaction,
    );
  });
}

export interface RecordWebhookOutboxInput {
  organisationId: number;
  referralId: number;
  referenceNumber: string;
  eventType: WebhookEventType;
  dedupeKey?: string;
  data: Record<string, unknown>;
}

export async function recordWebhookEventOutbox(
  input: RecordWebhookOutboxInput,
  transaction: Transaction,
): Promise<number[]> {
  const occurredAt = new Date().toISOString();

  if (input.dedupeKey) {
    const existing = await WebhookEvent.findOne({
      where: { organisationId: input.organisationId, dedupeKey: input.dedupeKey },
      transaction,
    });
    if (existing) {
      return [];
    }
  }

  const basePayload: WebhookEventPayloadData = {
    eventId: 0,
    eventType: input.eventType,
    occurredAt,
    organisationId: input.organisationId,
    referralId: input.referralId,
    referenceNumber: input.referenceNumber,
    data: input.data,
  };

  const event = await WebhookEvent.create(
    {
      organisationId: input.organisationId,
      referralId: input.referralId,
      eventType: input.eventType,
      payload: basePayload,
      dedupeKey: input.dedupeKey ?? null,
    },
    { transaction },
  );

  await event.update(
    {
      payload: {
        ...basePayload,
        eventId: event.id,
      },
    },
    { transaction },
  );

  const subscriptions = await WebhookSubscription.findAll({
    where: {
      organisationId: input.organisationId,
      isEnabled: true,
    },
    transaction,
  });

  const matchingSubs = subscriptions.filter(
    (sub) => Array.isArray(sub.events) && sub.events.includes(input.eventType),
  );
  if (matchingSubs.length === 0) {
    return [];
  }

  const deliveryIds: number[] = [];
  for (const sub of matchingSubs) {
    const [delivery] = await WebhookDelivery.findOrCreate({
      where: {
        webhookEventId: event.id,
        webhookSubscriptionId: sub.id,
      },
      defaults: {
        organisationId: input.organisationId,
        webhookEventId: event.id,
        webhookSubscriptionId: sub.id,
        status: 'PENDING',
        attemptCount: 0,
        maxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
        nextRetryAt: null,
      },
      transaction,
    });
    deliveryIds.push(delivery.id);
  }

  return deliveryIds;
}

export async function dispatchQueuedWebhookDeliveries(deliveryIds: number[]): Promise<void> {
  for (const deliveryId of deliveryIds) {
    try {
      await enqueueWebhookDelivery({ deliveryId });
    } catch {
      // Delivery stays PENDING in DB outbox and is picked up by the worker sweep.
    }
  }
}

export type WebhookFetchFn = (
  url: string,
  init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
    redirect: 'manual';
  },
) => Promise<{ ok: boolean; status: number }>;

export interface ProcessWebhookDeliveryResult {
  processed: boolean;
  status: WebhookDeliveryStatus | 'SKIPPED';
  nextRetryDelayMs?: number;
}

export async function processWebhookDelivery(
  deliveryId: number,
  options: {
    fetchFn?: WebhookFetchFn;
    dnsLookup?: DnsLookupFn;
    baseBackoffMs?: number;
  } = {},
): Promise<ProcessWebhookDeliveryResult> {
  const claimed = await sequelize.transaction(async (transaction) => {
    const delivery = await WebhookDelivery.findByPk(deliveryId, {
      transaction,
      lock: { level: transaction.LOCK.UPDATE, of: WebhookDelivery },
      skipLocked: true,
    });

    if (!delivery) {
      return null;
    }

    if (delivery.status === 'DELIVERED' || delivery.status === 'DEAD_LETTER') {
      return null;
    }

    if (delivery.attemptCount >= delivery.maxAttempts) {
      await delivery.update({ status: 'DEAD_LETTER', nextRetryAt: null }, { transaction });
      return null;
    }

    const event = await WebhookEvent.findByPk(delivery.webhookEventId, { transaction });
    const subscription = await WebhookSubscription.findByPk(delivery.webhookSubscriptionId, {
      transaction,
    });

    if (!event || !subscription) {
      return null;
    }

    return { delivery, event, subscription };
  });

  if (!claimed) {
    return { processed: false, status: 'SKIPPED' };
  }

  const { delivery, event, subscription } = claimed;
  const now = new Date();
  const nextAttemptCount = delivery.attemptCount + 1;
  const rawBody = JSON.stringify(event.payload);
  const timestampSeconds = String(Math.floor(now.getTime() / 1000));

  let responseStatusCode: number | null = null;
  let errorSummary: string | null = null;
  let delivered = false;

  try {
    await validateWebhookDestinationUrl(subscription.targetUrl, {
      dnsLookup: options.dnsLookup,
      allowUnresolvedHostnameInTest: env.NODE_ENV === 'test',
    });

    const signingSecret = decryptSigningSecret(subscription.signingSecretEncrypted);
    const signature = computeWebhookSignature(rawBody, signingSecret, timestampSeconds);

    const fetchImpl: WebhookFetchFn =
      options.fetchFn ??
      ((url, init) => {
        return fetch(url, init);
      });

    const response = await fetchImpl(subscription.targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Heron-Event': event.eventType,
        'X-Heron-Delivery': delivery.deliveryUuid,
        'X-Heron-Timestamp': timestampSeconds,
        'X-Heron-Signature': signature,
      },
      body: rawBody,
      signal: AbortSignal.timeout(env.WEBHOOK_REQUEST_TIMEOUT_MS),
      redirect: 'manual',
    });

    responseStatusCode = response.status;
    if (response.status >= 200 && response.status < 300) {
      delivered = true;
    } else {
      errorSummary = `Endpoint responded with HTTP ${String(response.status)}`;
    }
  } catch (error) {
    if (error instanceof AppError) {
      errorSummary = error.message.slice(0, 500);
    } else if (error instanceof Error) {
      errorSummary = (error.name === 'TimeoutError' ? 'Request timed out' : error.message).slice(
        0,
        500,
      );
    } else {
      errorSummary = 'Webhook delivery request failed';
    }
  }

  if (delivered) {
    await sequelize.transaction(async (transaction) => {
      await delivery.update(
        {
          status: 'DELIVERED',
          attemptCount: nextAttemptCount,
          lastAttemptAt: now,
          deliveredAt: now,
          responseStatusCode,
          nextRetryAt: null,
          errorSummary: null,
        },
        { transaction },
      );
      await subscription.update({ lastDeliveryAt: now }, { transaction });
    });

    return { processed: true, status: 'DELIVERED' };
  }

  const baseBackoff = options.baseBackoffMs ?? env.WEBHOOK_BASE_BACKOFF_MS;
  const reachedMax = nextAttemptCount >= delivery.maxAttempts;
  const delayMs = baseBackoff * 2 ** Math.max(0, nextAttemptCount - 1);
  const nextRetryAt = reachedMax ? null : new Date(now.getTime() + delayMs);
  const nextStatus: WebhookDeliveryStatus = reachedMax ? 'DEAD_LETTER' : 'FAILED';

  await delivery.update({
    status: nextStatus,
    attemptCount: nextAttemptCount,
    lastAttemptAt: now,
    responseStatusCode,
    nextRetryAt,
    errorSummary,
  });

  if (!reachedMax) {
    try {
      await enqueueWebhookDelivery({ deliveryId: delivery.id }, delayMs);
    } catch {
      // Periodic worker sweep will re-pick due FAILED deliveries.
    }
  }

  return {
    processed: true,
    status: nextStatus,
    nextRetryDelayMs: reachedMax ? undefined : delayMs,
  };
}

export async function sweepDueWebhookDeliveries(): Promise<number> {
  const now = new Date();
  const due = await WebhookDelivery.findAll({
    where: {
      status: { [Op.in]: ['PENDING', 'FAILED'] },
      [Op.or]: [{ nextRetryAt: null }, { nextRetryAt: { [Op.lte]: now } }],
    },
    order: [['createdAt', 'ASC']],
    limit: 50,
  });

  let processedCount = 0;
  for (const delivery of due) {
    const result = await processWebhookDelivery(delivery.id);
    if (result.processed) {
      processedCount += 1;
    }
  }
  return processedCount;
}

export async function listOrganisationWebhookDeliveries(
  organisationId: number,
  query: {
    subscriptionId?: number;
    status?: WebhookDeliveryStatus;
    eventType?: WebhookEventType;
    limit: number;
  },
): Promise<WebhookDeliveryDto[]> {
  const where: WhereOptions<WebhookDelivery> = { organisationId };
  if (query.subscriptionId) {
    where.webhookSubscriptionId = query.subscriptionId;
  }
  if (query.status) {
    where.status = query.status;
  }

  const deliveries = await WebhookDelivery.findAll({
    where,
    include: [
      {
        model: WebhookSubscription,
        as: 'subscription',
        required: false,
        attributes: ['id', 'name'],
      },
      {
        model: WebhookEvent,
        as: 'event',
        required: Boolean(query.eventType),
        where: query.eventType ? { eventType: query.eventType } : undefined,
        attributes: ['id', 'eventType', 'referralId'],
      },
    ],
    order: [['createdAt', 'DESC']],
    limit: query.limit,
  });

  return deliveries.map(toDeliveryDto);
}

export async function retryOrganisationWebhookDelivery(
  organisationId: number,
  deliveryId: number,
  actor: AuditActorContext & { actorUserId: number },
): Promise<WebhookDeliveryDto> {
  const delivery = await sequelize.transaction(async (transaction) => {
    const record = await WebhookDelivery.findOne({
      where: { id: deliveryId, organisationId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!record) {
      throw new AppError('Webhook delivery not found', 404, 'WEBHOOK_DELIVERY_NOT_FOUND');
    }
    if (record.status === 'DELIVERED') {
      throw new AppError('Delivered webhooks cannot be retried', 409, 'WEBHOOK_ALREADY_DELIVERED');
    }

    const nextMaxAttempts = Math.max(record.maxAttempts, record.attemptCount + 1);
    await record.update(
      {
        status: 'PENDING',
        maxAttempts: nextMaxAttempts,
        nextRetryAt: null,
        errorSummary: null,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'WEBHOOK',
        entityId: record.webhookSubscriptionId,
        action: 'DELIVERY_MANUAL_RETRY',
        metadata: { deliveryId: record.id },
      },
      transaction,
    );

    return record;
  });

  await dispatchQueuedWebhookDeliveries([delivery.id]);

  const hydrated = await WebhookDelivery.findByPk(delivery.id, {
    include: [
      {
        model: WebhookSubscription,
        as: 'subscription',
        required: false,
        attributes: ['id', 'name'],
      },
      {
        model: WebhookEvent,
        as: 'event',
        required: false,
        attributes: ['id', 'eventType', 'referralId'],
      },
    ],
  });

  return toDeliveryDto(hydrated ?? delivery);
}
