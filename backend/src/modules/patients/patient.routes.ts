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
  createPatientController,
  getPatientController,
  listPatientsController,
  updatePatientController,
} from './patient.controller.js';
import {
  createPatientBodySchema,
  listPatientsQuerySchema,
  patientIdParamsSchema,
  updatePatientBodySchema,
} from './patient.schema.js';

export function createPatientsRouter(): Router {
  const router = Router();

  router.use(requireAuth, requireTenantContext, requireRole('ADMIN', 'COORDINATOR'));

  router.get(
    '/',
    requirePermission(PERMISSIONS.PATIENTS_VIEW),
    validateRequest({ query: listPatientsQuerySchema }),
    listPatientsController,
  );

  router.get(
    '/:id',
    requirePermission(PERMISSIONS.PATIENTS_VIEW),
    validateRequest({ params: patientIdParamsSchema }),
    getPatientController,
  );

  router.post(
    '/',
    requirePermission(PERMISSIONS.PATIENTS_MANAGE),
    validateRequest({ body: createPatientBodySchema }),
    createPatientController,
  );

  router.patch(
    '/:id',
    requirePermission(PERMISSIONS.PATIENTS_MANAGE),
    validateRequest({ params: patientIdParamsSchema, body: updatePatientBodySchema }),
    updatePatientController,
  );

  return router;
}
