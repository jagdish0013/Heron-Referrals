import { Router } from 'express';

import { PERMISSIONS } from '../../common/permissions.js';
import {
  requireAuth,
  requirePermission,
  requireRole,
  requireTenantContext,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import type { ObjectStorageService } from '../../services/storage.service.js';

import { createReportsControllers } from './reports.controller.js';
import {
  createReportExportBodySchema,
  exportJobIdParamsSchema,
  reportDateRangeQuerySchema,
} from './reports.schema.js';

export function createReportsAdminRouter(storageService?: ObjectStorageService): Router {
  const router = Router();
  const controllers = createReportsControllers(storageService);

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.REPORTS_VIEW),
  );

  router.get(
    '/urgent-referrals',
    validateRequest({ query: reportDateRangeQuerySchema }),
    controllers.urgentReferrals,
  );
  router.get(
    '/referrals-by-specialty',
    validateRequest({ query: reportDateRangeQuerySchema }),
    controllers.referralsBySpecialty,
  );
  router.get(
    '/average-booking-time',
    validateRequest({ query: reportDateRangeQuerySchema }),
    controllers.averageBookingTime,
  );

  router.post(
    '/exports',
    requirePermission(PERMISSIONS.REPORTS_EXPORT),
    validateRequest({ body: createReportExportBodySchema }),
    controllers.createExport,
  );
  router.get('/exports', requirePermission(PERMISSIONS.REPORTS_EXPORT), controllers.listExports);
  router.get(
    '/exports/:id',
    requirePermission(PERMISSIONS.REPORTS_EXPORT),
    validateRequest({ params: exportJobIdParamsSchema }),
    controllers.getExport,
  );
  router.get(
    '/exports/:id/download',
    requirePermission(PERMISSIONS.REPORTS_EXPORT),
    validateRequest({ params: exportJobIdParamsSchema }),
    controllers.downloadExport,
  );

  return router;
}
