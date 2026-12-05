import { Queue } from 'bullmq';

import { env } from '../config/env.js';

export const PDF_EXTRACTION_QUEUE_NAME = 'referral-pdf-extraction';

export interface PdfExtractionJobPayload {
  referralId: number;
  organisationId: number;
}

export type EnqueuePdfExtractionFn = (payload: PdfExtractionJobPayload) => Promise<void>;

export function getBullMqConnectionOptions() {
  return {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
  };
}

let sharedQueue: Queue<PdfExtractionJobPayload> | null = null;

function getQueue(): Queue<PdfExtractionJobPayload> {
  sharedQueue ??= new Queue<PdfExtractionJobPayload>(PDF_EXTRACTION_QUEUE_NAME, {
    connection: getBullMqConnectionOptions(),
  });
  return sharedQueue;
}

export async function enqueuePdfExtraction(payload: PdfExtractionJobPayload): Promise<void> {
  const queue = getQueue();
  await queue.add('extract-referral-pdf', payload, {
    jobId: `referral-${String(payload.referralId)}`,
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 2000,
    },
    removeOnComplete: 100,
    removeOnFail: 100,
  });
}

export async function closePdfExtractionQueue(): Promise<void> {
  if (sharedQueue) {
    await sharedQueue.close();
    sharedQueue = null;
  }
}
