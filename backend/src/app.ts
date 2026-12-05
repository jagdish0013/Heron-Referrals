import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';

import { env } from './config/env.js';
import type { EnqueuePdfExtractionFn } from './jobs/pdfExtractionQueue.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFoundHandler.js';
import { createAdminRouter } from './routes/admin.routes.js';
import { createDocsRouter } from './routes/docs.routes.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createApiRouter } from './routes/index.js';
import type { ObjectStorageService } from './services/storage.service.js';
import { defaultReadinessDependencies, type ReadinessDependencies } from './utils/healthChecks.js';

export interface CreateAppOptions {
  readinessDependencies?: ReadinessDependencies;
  loginRateLimitMax?: number;
  storageService?: ObjectStorageService;
  enqueueExtraction?: EnqueuePdfExtractionFn;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Instance-Id', env.INSTANCE_ID);
    next();
  });

  app.use(
    '/health',
    createHealthRouter(options.readinessDependencies ?? defaultReadinessDependencies),
  );
  app.use('/api/admin', createAdminRouter(options.storageService));
  app.use('/api', createDocsRouter());
  app.use(
    '/api/v1',
    createApiRouter({
      loginRateLimitMax: options.loginRateLimitMax,
      storageService: options.storageService,
      enqueueExtraction: options.enqueueExtraction,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
