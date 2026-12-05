import { Router } from 'express';

import { createApiKeysAdminRouter } from '../modules/apiKeys/apiKey.routes.js';
import { createAuditLogsAdminRouter } from '../modules/audit/audit.routes.js';
import { createReportsAdminRouter } from '../modules/reports/reports.routes.js';
import { createWebhooksAdminRouter } from '../modules/webhooks/webhook.routes.js';
import type { ObjectStorageService } from '../services/storage.service.js';

export function createAdminRouter(storageService?: ObjectStorageService): Router {
  const router = Router();

  router.use('/api-keys', createApiKeysAdminRouter());
  router.use('/webhooks', createWebhooksAdminRouter());
  router.use('/audit-logs', createAuditLogsAdminRouter());
  router.use('/reports', createReportsAdminRouter(storageService));

  return router;
}
