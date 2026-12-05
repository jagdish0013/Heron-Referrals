import { Queue } from 'bullmq';

import { env } from '../../config/env.js';
import { getBullMqConnectionOptions } from '../../jobs/pdfExtractionQueue.js';

export const EMAIL_NOTIFICATION_QUEUE_NAME = 'email-notifications';

export interface EmailNotificationJobPayload {
  notificationId: number;
}

let emailQueue: Queue<EmailNotificationJobPayload> | null = null;

function getEmailQueue(): Queue<EmailNotificationJobPayload> {
  emailQueue ??= new Queue<EmailNotificationJobPayload>(EMAIL_NOTIFICATION_QUEUE_NAME, {
    connection: getBullMqConnectionOptions(),
    defaultJobOptions: {
      removeOnComplete: 200,
      removeOnFail: 200,
    },
  });
  return emailQueue;
}

export async function enqueueEmailNotification(
  payload: EmailNotificationJobPayload,
  delayMs = 0,
): Promise<void> {
  if (env.NODE_ENV === 'test') {
    return;
  }

  const queue = getEmailQueue();
  await queue.add(
    'send-email',
    payload,
    delayMs > 0 ? { delay: delayMs } : { jobId: `email-${String(payload.notificationId)}` },
  );
}

export async function closeEmailQueue(): Promise<void> {
  if (emailQueue) {
    await emailQueue.close();
    emailQueue = null;
  }
}
