import { Worker } from 'bullmq';
import { Redis } from 'ioredis';

import { env } from '../config/env.js';
import { closeDatabase, connectDatabase } from '../database/index.js';
import '../database/models.js';
import {
  processEmailNotification,
  sweepDueEmailNotifications,
  sweepOverdueUrgentDeadlineEmailAlerts,
} from '../modules/notifications/email.service.js';
import {
  EMAIL_NOTIFICATION_QUEUE_NAME,
  type EmailNotificationJobPayload,
} from '../modules/notifications/emailQueue.js';
import {
  REPORT_EXPORT_QUEUE_NAME,
  type ReportExportQueuePayload,
} from '../modules/reports/exportQueue.js';
import {
  processReportExportJob,
  sweepPendingReportExports,
} from '../modules/reports/reports.service.js';
import {
  processWebhookDelivery,
  sweepDueWebhookDeliveries,
} from '../modules/webhooks/webhook.service.js';
import {
  WEBHOOK_DELIVERY_QUEUE_NAME,
  type WebhookDeliveryJobPayload,
} from '../modules/webhooks/webhookQueue.js';
import { setRealtimeBroadcaster } from '../realtime/realtimeEmitter.js';
import { logger } from '../utils/logger.js';

import { processReferralExtraction } from './pdfExtractionProcessor.js';
import {
  getBullMqConnectionOptions,
  PDF_EXTRACTION_QUEUE_NAME,
  type PdfExtractionJobPayload,
} from './pdfExtractionQueue.js';

async function startWorker(): Promise<void> {
  try {
    await connectDatabase();
  } catch (error) {
    logger.warn({ err: error }, 'Worker started before PostgreSQL was ready');
  }

  let relayPubClient: Redis | null = null;
  if (env.NODE_ENV !== 'test') {
    relayPubClient = new Redis({
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      password: env.REDIS_PASSWORD || undefined,
      maxRetriesPerRequest: 3,
    });
    const activePub = relayPubClient;
    setRealtimeBroadcaster(async (rooms, payload) => {
      await activePub.publish('heron:realtime:relay', JSON.stringify({ rooms, payload }));
    });
  }

  const connection = getBullMqConnectionOptions();

  const extractionWorker = new Worker<PdfExtractionJobPayload>(
    PDF_EXTRACTION_QUEUE_NAME,
    async (job) => {
      await processReferralExtraction(job.data.referralId, job.data.organisationId);
    },
    { connection, concurrency: 2 },
  );

  const webhookWorker = new Worker<WebhookDeliveryJobPayload>(
    WEBHOOK_DELIVERY_QUEUE_NAME,
    async (job) => {
      await processWebhookDelivery(job.data.deliveryId);
    },
    { connection, concurrency: 4 },
  );

  const emailWorker = new Worker<EmailNotificationJobPayload>(
    EMAIL_NOTIFICATION_QUEUE_NAME,
    async (job) => {
      await processEmailNotification(job.data.notificationId);
    },
    { connection, concurrency: 2 },
  );

  const exportWorker = new Worker<ReportExportQueuePayload>(
    REPORT_EXPORT_QUEUE_NAME,
    async (job) => {
      await processReportExportJob(job.data.exportJobId);
    },
    { connection, concurrency: 1 },
  );

  const workers = [extractionWorker, webhookWorker, emailWorker, exportWorker];
  for (const w of workers) {
    w.on('failed', (job, error) => {
      logger.error({ queue: w.name, jobId: job?.id, err: error }, 'Background job failed');
    });
    w.on('error', (error) => {
      logger.error({ queue: w.name, err: error }, 'Worker connection error');
    });
  }

  const runSweeps = async (): Promise<void> => {
    try {
      await sweepDueWebhookDeliveries();
      await sweepOverdueUrgentDeadlineEmailAlerts();
      await sweepDueEmailNotifications();
      await sweepPendingReportExports();
    } catch (error) {
      logger.warn({ err: error }, 'Background outbox/deadline sweep encountered an error');
    }
  };

  void runSweeps();
  const sweepTimer = setInterval(() => {
    void runSweeps();
  }, env.URGENT_DEADLINE_SWEEP_INTERVAL_MS);
  sweepTimer.unref();

  logger.info('Heron Referrals background worker running');

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'Shutting down background worker');
    clearInterval(sweepTimer);
    setRealtimeBroadcaster(null);
    void Promise.allSettled([
      ...workers.map((w) => w.close()),
      relayPubClient ? relayPubClient.quit() : Promise.resolve(),
      closeDatabase(),
    ]).finally(() => {
      process.exit();
    });
  };

  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
}

void startWorker();
