import { Router } from 'express';

import { PERMISSIONS } from '../../common/permissions.js';
import {
  requireAuth,
  requirePermission,
  requireRole,
  requireTenantContext,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validateRequest.js';

import {
  createTriageRuleController,
  deleteTriageRuleController,
  getTriageRuleController,
  listTriageRulesController,
  reorderTriageRulesController,
  updateTriageRuleController,
  updateTriageRuleStatusController,
} from './triageRule.controller.js';
import {
  createTriageRuleBodySchema,
  reorderTriageRulesBodySchema,
  triageRuleIdParamsSchema,
  updateTriageRuleBodySchema,
  updateTriageRuleStatusBodySchema,
} from './triageRule.schema.js';

export function createTriageRulesRouter(): Router {
  const router = Router();

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.TRIAGE_RULES_MANAGE),
  );

  router.get('/', listTriageRulesController);

  router.patch(
    '/reorder',
    validateRequest({ body: reorderTriageRulesBodySchema }),
    reorderTriageRulesController,
  );

  router.get(
    '/:id',
    validateRequest({ params: triageRuleIdParamsSchema }),
    getTriageRuleController,
  );

  router.post(
    '/',
    validateRequest({ body: createTriageRuleBodySchema }),
    createTriageRuleController,
  );

  router.patch(
    '/:id',
    validateRequest({ params: triageRuleIdParamsSchema, body: updateTriageRuleBodySchema }),
    updateTriageRuleController,
  );

  router.patch(
    '/:id/status',
    validateRequest({ params: triageRuleIdParamsSchema, body: updateTriageRuleStatusBodySchema }),
    updateTriageRuleStatusController,
  );

  router.delete(
    '/:id',
    validateRequest({ params: triageRuleIdParamsSchema }),
    deleteTriageRuleController,
  );

  return router;
}
