import { Router } from 'express';
import multer from 'multer';

import { PERMISSIONS } from '../../common/permissions.js';
import { env } from '../../config/env.js';
import { requireJwtOrApiKey } from '../../middleware/apiKeyAuth.middleware.js';
import {
  requireAuth,
  requirePermission,
  requireRole,
  requireTenantContext,
} from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validateRequest.js';

import { createReferralControllers, type ReferralControllerDeps } from './referral.controller.js';
import {
  bookAppointmentBodySchema,
  createAndLinkPatientBodySchema,
  createTriageNoteBodySchema,
  linkPatientBodySchema,
  patchReferralBodySchema,
  reassignTriageBodySchema,
  referralIdParamsSchema,
  submitForTriageBodySchema,
  triageDecisionBodySchema,
  updateExtractedDataBodySchema,
} from './referral.schema.js';

export function createReferralsRouter(deps: ReferralControllerDeps): Router {
  const router = Router();
  const controllers = createReferralControllers(deps);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: env.MAX_PDF_UPLOAD_BYTES,
      files: 1,
    },
  });

  router.post(
    '/',
    requireJwtOrApiKey('READ_WRITE'),
    upload.single('file'),
    controllers.uploadReferral,
  );

  router.get('/', requireJwtOrApiKey('READ_ONLY'), controllers.listReferrals);

  router.get(
    '/assignees',
    requireAuth,
    requireTenantContext,
    requireRole('ADMIN', 'COORDINATOR', 'CLINICIAN'),
    requirePermission(PERMISSIONS.REFERRALS_VIEW),
    controllers.listAssignees,
  );

  router.get(
    '/:id',
    requireJwtOrApiKey('READ_ONLY'),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.getReferral,
  );

  router.post(
    '/:id/seen',
    requireJwtOrApiKey('READ_WRITE'),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.markSeen,
  );

  router.use(requireAuth, requireTenantContext);

  router.patch(
    '/:id',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_MANAGE),
    validateRequest({ params: referralIdParamsSchema, body: patchReferralBodySchema }),
    controllers.patchReferral,
  );

  router.get(
    '/:id/presence',
    requireRole('ADMIN', 'COORDINATOR', 'CLINICIAN'),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.getPresence,
  );

  router.get(
    '/:id/letter',
    requireRole('ADMIN', 'COORDINATOR', 'CLINICIAN'),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.getReferralLetter,
  );

  router.get(
    '/:id/processing-status',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_VIEW),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.getProcessingStatus,
  );

  router.patch(
    '/:id/extracted-data',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_MANAGE),
    validateRequest({ params: referralIdParamsSchema, body: updateExtractedDataBodySchema }),
    controllers.updateExtractedData,
  );

  router.get(
    '/:id/patient-match',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_VIEW),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.getPatientMatch,
  );

  router.post(
    '/:id/confirm-patient',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_MANAGE),
    validateRequest({ params: referralIdParamsSchema, body: linkPatientBodySchema }),
    controllers.confirmPatient,
  );

  router.post(
    '/:id/select-patient',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_MANAGE),
    validateRequest({ params: referralIdParamsSchema, body: linkPatientBodySchema }),
    controllers.selectPatient,
  );

  router.post(
    '/:id/create-patient',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_MANAGE),
    validateRequest({ params: referralIdParamsSchema, body: createAndLinkPatientBodySchema }),
    controllers.createPatientForReferral,
  );

  router.post(
    '/:id/submit-for-triage',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_INTAKE_MANAGE),
    validateRequest({ params: referralIdParamsSchema, body: submitForTriageBodySchema }),
    controllers.submitForTriage,
  );

  router.get(
    '/:id/triage',
    requireRole('ADMIN', 'COORDINATOR', 'CLINICIAN'),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.getTriageDetails,
  );

  router.post(
    '/:id/triage-decisions',
    requireRole('ADMIN', 'CLINICIAN'),
    requirePermission(PERMISSIONS.TRIAGE_DECIDE),
    validateRequest({ params: referralIdParamsSchema, body: triageDecisionBodySchema }),
    controllers.submitTriageDecision,
  );

  router.patch(
    '/:id/triage-assignments',
    requireRole('ADMIN'),
    requirePermission(PERMISSIONS.TRIAGE_REASSIGN),
    validateRequest({ params: referralIdParamsSchema, body: reassignTriageBodySchema }),
    controllers.reassignTriage,
  );

  router.get(
    '/:id/triage-notes',
    requireRole('ADMIN', 'CLINICIAN'),
    requirePermission(PERMISSIONS.TRIAGE_NOTES_ACCESS),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.listTriageNotes,
  );

  router.post(
    '/:id/triage-notes',
    requireRole('ADMIN', 'CLINICIAN'),
    requirePermission(PERMISSIONS.TRIAGE_NOTES_ACCESS),
    validateRequest({ params: referralIdParamsSchema, body: createTriageNoteBodySchema }),
    controllers.createTriageNote,
  );

  router.post(
    '/:id/book',
    requireRole('ADMIN', 'COORDINATOR'),
    requirePermission(PERMISSIONS.REFERRALS_BOOK),
    validateRequest({ params: referralIdParamsSchema, body: bookAppointmentBodySchema }),
    controllers.bookAppointment,
  );

  router.get(
    '/:id/bookings',
    requireRole('ADMIN', 'COORDINATOR', 'CLINICIAN'),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.listBookings,
  );

  router.get(
    '/:id/history',
    requireRole('ADMIN', 'COORDINATOR', 'CLINICIAN'),
    requirePermission(PERMISSIONS.WORKFLOW_HISTORY_VIEW),
    validateRequest({ params: referralIdParamsSchema }),
    controllers.listHistory,
  );

  return router;
}
