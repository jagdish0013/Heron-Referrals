import { Router } from 'express';

import { PERMISSIONS } from '../../common/permissions.js';
import {
  requireAuth,
  requirePermission,
  requireRole,
  requireTenantContext,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validateRequest.js';

import { listAuditLogsController } from './audit.controller.js';
import { listAuditLogsQuerySchema } from './audit.schema.js';

export function createAuditLogsAdminRouter(): Router {
  const router = Router();

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.AUDIT_LOGS_VIEW),
  );

  router.get('/', validateRequest({ query: listAuditLogsQuerySchema }), listAuditLogsController);

  return router;
}
