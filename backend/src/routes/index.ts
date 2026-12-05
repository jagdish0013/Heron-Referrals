import { Router, type Request, type Response } from 'express';

import { env } from '../config/env.js';
import { enqueuePdfExtraction, type EnqueuePdfExtractionFn } from '../jobs/pdfExtractionQueue.js';
import { createAuthRouter, type AuthRouterOptions } from '../modules/auth/auth.routes.js';
import { createOrganisationRouter } from '../modules/organisations/organisation.routes.js';
import { createPatientsRouter } from '../modules/patients/patient.routes.js';
import { createReferralsRouter } from '../modules/referrals/referral.routes.js';
import { createTriageRulesRouter } from '../modules/rules/triageRule.routes.js';
import { createTriageRouter } from '../modules/triage/triage.routes.js';
import { createUsersRouter } from '../modules/users/user.routes.js';
import { defaultStorageService, type ObjectStorageService } from '../services/storage.service.js';

import { createAdminRouter } from './admin.routes.js';
import { createDocsRouter } from './docs.routes.js';

export interface ApiRouterOptions extends AuthRouterOptions {
  storageService?: ObjectStorageService;
  enqueueExtraction?: EnqueuePdfExtractionFn;
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const router = Router();
  const storageService = options.storageService ?? defaultStorageService;

  router.get('/', (_req: Request, res: Response) => {
    res.status(200).json({
      service: 'heron-referrals-api',
      version: '0.1.0',
      instance: env.INSTANCE_ID,
      environment: env.NODE_ENV,
    });
  });

  router.use('/auth', createAuthRouter({ loginRateLimitMax: options.loginRateLimitMax }));
  router.use('/users', createUsersRouter());
  router.use('/organisation', createOrganisationRouter());
  router.use('/patients', createPatientsRouter());
  router.use('/triage-rules', createTriageRulesRouter());
  router.use('/triage', createTriageRouter());
  router.use(
    '/referrals',
    createReferralsRouter({
      storageService,
      enqueueExtraction: options.enqueueExtraction ?? enqueuePdfExtraction,
    }),
  );
  router.use('/admin', createAdminRouter(storageService));
  router.use('/', createDocsRouter());

  return router;
}
