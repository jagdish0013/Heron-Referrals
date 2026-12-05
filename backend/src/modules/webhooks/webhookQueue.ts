import { Queue } from 'bullmq';

import { env } from '../../config/env.js';
import { getBullMqConnectionOptions } from '../../jobs/pdfExtractionQueue.js';

export const WEBHOOK_DELIVERY_QUEUE_NAME = 'webhook-delivery';

export interface WebhookDeliveryJobPayload {
  deliveryId: number;
}

let webhookQueue: Queue<WebhookDeliveryJobPayload> | null = null;

function getWebhookQueue(): Queue<WebhookDeliveryJobPayload> {
  webhookQueue ??= new Queue<WebhookDeliveryJobPayload>(WEBHOOK_DELIVERY_QUEUE_NAME, {
    connection: getBullMqConnectionOptions(),
    defaultJobOptions: {
      removeOnComplete: 200,
      removeOnFail: 200,
    },
  });
  return webhookQueue;
}

export async function enqueueWebhookDelivery(
  payload: WebhookDeliveryJobPayload,
  delayMs = 0,
): Promise<void> {
  if (env.NODE_ENV === 'test') {
    return;
  }

  const queue = getWebhookQueue();
  await queue.add(
    'deliver',
    payload,
    delayMs > 0 ? { delay: delayMs } : { jobId: `wh-deliv-${String(payload.deliveryId)}` },
  );
}

export async function closeWebhookQueue(): Promise<void> {
  if (webhookQueue) {
    await webhookQueue.close();
    webhookQueue = null;
  }
}
