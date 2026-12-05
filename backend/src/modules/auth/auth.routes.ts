import { Router } from 'express';
import rateLimit from 'express-rate-limit';

import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validateRequest.js';

import {
  getMeController,
  loginController,
  logoutController,
  refreshController,
  updateMeController,
} from './auth.controller.js';
import { loginBodySchema, updateProfileBodySchema } from './auth.schema.js';

export interface AuthRouterOptions {
  loginRateLimitMax?: number;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    limit: options.loginRateLimitMax ?? (env.NODE_ENV === 'test' ? 1000 : env.AUTH_RATE_LIMIT_MAX),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many login attempts, please try again later',
      },
    },
  });

  router.post('/login', loginLimiter, validateRequest({ body: loginBodySchema }), loginController);
  router.post('/refresh', refreshController);
  router.post('/logout', logoutController);
  router.get('/me', requireAuth, getMeController);
  router.patch(
    '/me',
    requireAuth,
    validateRequest({ body: updateProfileBodySchema }),
    updateMeController,
  );

  return router;
}
