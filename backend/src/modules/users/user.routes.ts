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
  createUserController,
  getUserController,
  listUsersController,
  updateUserController,
  updateUserStatusController,
} from './user.controller.js';
import {
  createUserBodySchema,
  listUsersQuerySchema,
  updateUserBodySchema,
  updateUserStatusBodySchema,
  userIdParamsSchema,
} from './user.schema.js';

export function createUsersRouter(): Router {
  const router = Router();

  router.use(requireAuth, requireTenantContext, requireRole('ADMIN'));

  router.get(
    '/',
    requirePermission(PERMISSIONS.USERS_VIEW),
    validateRequest({ query: listUsersQuerySchema }),
    listUsersController,
  );

  router.get(
    '/:id',
    requirePermission(PERMISSIONS.USERS_VIEW),
    validateRequest({ params: userIdParamsSchema }),
    getUserController,
  );

  router.post(
    '/',
    requirePermission(PERMISSIONS.USERS_MANAGE),
    validateRequest({ body: createUserBodySchema }),
    createUserController,
  );

  router.patch(
    '/:id',
    requirePermission(PERMISSIONS.USERS_MANAGE),
    validateRequest({ params: userIdParamsSchema, body: updateUserBodySchema }),
    updateUserController,
  );

  router.patch(
    '/:id/status',
    requirePermission(PERMISSIONS.USERS_MANAGE),
    validateRequest({ params: userIdParamsSchema, body: updateUserStatusBodySchema }),
    updateUserStatusController,
  );

  return router;
}
