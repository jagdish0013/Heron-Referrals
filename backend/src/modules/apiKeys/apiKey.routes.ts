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
  createApiKeyController,
  getApiKeyController,
  listApiKeysController,
  revokeApiKeyController,
} from './apiKey.controller.js';
import { apiKeyIdParamsSchema, createApiKeyBodySchema } from './apiKey.schema.js';

export function createApiKeysAdminRouter(): Router {
  const router = Router();

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.API_KEYS_MANAGE),
  );

  router.post('/', validateRequest({ body: createApiKeyBodySchema }), createApiKeyController);
  router.get('/', listApiKeysController);
  router.get('/:id', validateRequest({ params: apiKeyIdParamsSchema }), getApiKeyController);
  router.post(
    '/:id/revoke',
    validateRequest({ params: apiKeyIdParamsSchema }),
    revokeApiKeyController,
  );

  return router;
}
