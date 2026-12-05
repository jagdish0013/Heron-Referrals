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
  getOrganisationController,
  updateOrganisationController,
} from './organisation.controller.js';
import { updateOrganisationBodySchema } from './organisation.schema.js';

export function createOrganisationRouter(): Router {
  const router = Router();

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.ORGANISATION_SETTINGS_MANAGE),
  );

  router.get('/', getOrganisationController);
  router.patch(
    '/',
    validateRequest({ body: updateOrganisationBodySchema }),
    updateOrganisationController,
  );

  return router;
}
