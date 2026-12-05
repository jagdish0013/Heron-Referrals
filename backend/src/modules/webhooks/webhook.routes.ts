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
  createWebhookController,
  deleteWebhookController,
  getWebhookController,
  listWebhookDeliveriesController,
  listWebhooksController,
  retryWebhookDeliveryController,
  rotateWebhookSecretController,
  updateWebhookController,
} from './webhook.controller.js';
import {
  createWebhookBodySchema,
  listWebhookDeliveriesQuerySchema,
  updateWebhookBodySchema,
  webhookIdParamsSchema,
} from './webhook.schema.js';

export function createWebhooksAdminRouter(): Router {
  const router = Router();

  router.use(
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.WEBHOOKS_MANAGE),
  );

  router.get(
    '/deliveries',
    validateRequest({ query: listWebhookDeliveriesQuerySchema }),
    listWebhookDeliveriesController,
  );
  router.post(
    '/deliveries/:id/retry',
    validateRequest({ params: webhookIdParamsSchema }),
    retryWebhookDeliveryController,
  );

  router.post('/', validateRequest({ body: createWebhookBodySchema }), createWebhookController);
  router.get('/', listWebhooksController);
  router.get('/:id', validateRequest({ params: webhookIdParamsSchema }), getWebhookController);
  router.patch(
    '/:id',
    validateRequest({ params: webhookIdParamsSchema, body: updateWebhookBodySchema }),
    updateWebhookController,
  );
  router.post(
    '/:id/rotate-secret',
    validateRequest({ params: webhookIdParamsSchema }),
    rotateWebhookSecretController,
  );
  router.delete(
    '/:id',
    validateRequest({ params: webhookIdParamsSchema }),
    deleteWebhookController,
  );

  return router;
}
