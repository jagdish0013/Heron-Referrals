import { createServer } from 'node:http';

import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDatabase, connectDatabase } from './database/index.js';
import { closePdfExtractionQueue } from './jobs/pdfExtractionQueue.js';
import { closeEmailQueue } from './modules/notifications/emailQueue.js';
import { closeReportExportQueue } from './modules/reports/exportQueue.js';
import { closeWebhookQueue } from './modules/webhooks/webhookQueue.js';
import { createSocketServer } from './realtime/socketServer.js';
import { logger } from './utils/logger.js';

async function startServer(): Promise<void> {
  try {
    await connectDatabase();
  } catch (error) {
    logger.warn(
      { err: error },
      'Starting API without an active database connection; readiness will report degraded until PostgreSQL is available',
    );
  }

  const app = createApp();
  const httpServer = createServer(app);
  const realtimeHandle = await createSocketServer(httpServer);

  const server = httpServer.listen(env.PORT, () => {
    logger.info({ port: env.PORT, instance: env.INSTANCE_ID }, 'Heron Referrals API listening');
  });

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'Shutting down API server');
    server.close((closeError) => {
      if (closeError) {
        logger.error({ err: closeError }, 'Error closing HTTP server');
        process.exitCode = 1;
      }
      void Promise.allSettled([
        realtimeHandle.close(),
        closePdfExtractionQueue(),
        closeEmailQueue(),
        closeReportExportQueue(),
        closeWebhookQueue(),
        closeDatabase(),
      ])
        .catch((dbError: unknown) => {
          logger.error({ err: dbError }, 'Error closing server resources');
          process.exitCode = 1;
        })
        .finally(() => {
          process.exit();
        });
    });
  };

  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
}

void startServer();
