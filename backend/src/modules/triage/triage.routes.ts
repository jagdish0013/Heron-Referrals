import { Router, type NextFunction, type Request, type Response } from 'express';

import { AppError } from '../../common/errors.js';
import { PERMISSIONS } from '../../common/permissions.js';
import {
  getAuthenticatedTenantId,
  requireAuth,
  requirePermission,
  requireRole,
  requireTenantContext,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validateRequest.js';
import { listReferralsQuerySchema, type ListReferralsQuery } from '../referrals/referral.schema.js';
import { listTriageQueueForUser } from '../referrals/workflow.service.js';

export function createTriageRouter(): Router {
  const router = Router();

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN', 'CLINICIAN'),
    requirePermission(PERMISSIONS.TRIAGE_QUEUE_VIEW),
  );

  router.get(
    '/referrals',
    validateRequest({ query: listReferralsQuerySchema }),
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const organisationId = getAuthenticatedTenantId(req);
        if (!req.auth) {
          next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
          return;
        }
        const query = req.query as unknown as ListReferralsQuery;
        const result = await listTriageQueueForUser(
          organisationId,
          req.auth.userId,
          req.auth.role,
          query,
        );
        res.status(200).json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
