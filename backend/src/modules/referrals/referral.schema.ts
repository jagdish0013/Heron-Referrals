import { z } from 'zod';

import { idParamSchema, positiveIntIdSchema } from '../../common/identifiers.js';
import { dobSchema, mrnSchema } from '../../common/schemas.js';
import { createPatientBodySchema } from '../patients/patient.schema.js';
import { isValidIsoDate } from '../patients/patientNormalization.js';
import { TRIAGE_DECISIONS } from '../triage/triageDecision.model.js';

import {
  PROCESSING_STATUSES,
  REFERRAL_STATES,
  SPECIALTIES,
  URGENCY_LEVELS,
} from './referral.types.js';

export const referralIdParamsSchema = idParamSchema('referral ID');

const REFERRAL_SORT_FIELDS = [
  'receivedAt',
  'updatedAt',
  'urgentDeadlineAt',
  'patientName',
  'urgency',
  'state',
] as const;

export const listReferralsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    search: z.string().trim().max(120).optional(),
    state: z.enum(REFERRAL_STATES).optional(),
    processingStatus: z.enum(PROCESSING_STATUSES).optional(),
    assignedClinicianId: positiveIntIdSchema('clinician ID').optional(),
    specialty: z.enum(SPECIALTIES).optional(),
    urgency: z.enum(URGENCY_LEVELS).optional(),
    receivedFrom: z
      .string()
      .trim()
      .refine((v) => isValidIsoDate(v) || !Number.isNaN(Date.parse(v)), 'Invalid receivedFrom date')
      .optional(),
    receivedTo: z
      .string()
      .trim()
      .refine((v) => isValidIsoDate(v) || !Number.isNaN(Date.parse(v)), 'Invalid receivedTo date')
      .optional(),
    overdueOnly: z.enum(['true', 'false']).optional(),
    patientName: z.string().trim().max(120).optional(),
    mrn: z.string().trim().max(80).optional(),
    referringPractice: z.string().trim().max(120).optional(),
    sortBy: z.enum(REFERRAL_SORT_FIELDS).default('receivedAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict();

const editableReferralFieldsShape = {
  patientName: z.string().trim().min(2).max(200).optional(),
  dateOfBirth: dobSchema.optional(),
  mrn: mrnSchema.nullable().optional(),
  referringPractice: z.string().trim().min(1).max(200).optional(),
  referringDoctor: z.string().trim().min(1).max(200).optional(),
  letterDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, 'Letter date must be a valid YYYY-MM-DD date')
    .optional(),
  urgency: z.enum(URGENCY_LEVELS).optional(),
  specialty: z.enum(SPECIALTIES).optional(),
};

export const updateExtractedDataBodySchema = z
  .object({
    ...editableReferralFieldsShape,
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .refine(
    (data) => {
      const { expectedVersion: _v, ...rest } = data;
      return Object.keys(rest).length > 0;
    },
    {
      message: 'At least one field correction must be provided',
    },
  );

export const patchReferralBodySchema = z
  .object({
    ...editableReferralFieldsShape,
    expectedVersion: z.number().int().min(1).optional(),
    version: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const versionValue = data.expectedVersion ?? data.version;
    if (!versionValue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'expectedVersion (or version) is required for referral updates',
        path: ['expectedVersion'],
      });
    }
    const { expectedVersion: _ev, version: _v, ...rest } = data;
    if (Object.keys(rest).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one referral field must be provided to update',
        path: ['root'],
      });
    }
  });

export const submitForTriageBodySchema = z
  .object({
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .optional()
  .default({});

export const linkPatientBodySchema = z
  .object({
    patientId: positiveIntIdSchema('patient ID'),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const createAndLinkPatientBodySchema = createPatientBodySchema.extend({
  expectedVersion: z.number().int().min(1).optional(),
});

export const triageDecisionBodySchema = z
  .object({
    decision: z.enum(TRIAGE_DECISIONS),
    reason: z.string().trim().max(1000).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if ((data.decision === 'REJECT' || data.decision === 'ON_HOLD') && !data.reason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          data.decision === 'REJECT'
            ? 'A rejection reason is mandatory'
            : 'A hold comment is mandatory',
        path: ['reason'],
      });
    }
  });

export const reassignTriageBodySchema = z
  .object({
    fromUserId: positiveIntIdSchema('fromUserId').optional(),
    toUserId: positiveIntIdSchema('toUserId'),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const bookAppointmentBodySchema = z
  .object({
    appointmentAt: z
      .string()
      .trim()
      .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid appointment date/time'),
    appointmentReference: z.string().trim().min(1).max(120).optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const markSeenBodySchema = z
  .object({
    appointmentReference: z.string().trim().min(1, 'Appointment reference is required').max(120),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const createTriageNoteBodySchema = z
  .object({
    content: z.string().trim().min(1, 'Triage note content is required').max(4000),
  })
  .strict();

export type ListReferralsQuery = z.infer<typeof listReferralsQuerySchema>;
export type UpdateExtractedDataInput = z.infer<typeof updateExtractedDataBodySchema>;
export type PatchReferralInput = z.infer<typeof patchReferralBodySchema>;
export type SubmitForTriageInput = z.infer<typeof submitForTriageBodySchema>;
export type LinkPatientInput = z.infer<typeof linkPatientBodySchema>;
export type CreateAndLinkPatientInput = z.infer<typeof createAndLinkPatientBodySchema>;
export type TriageDecisionInput = z.infer<typeof triageDecisionBodySchema>;
export type ReassignTriageInput = z.infer<typeof reassignTriageBodySchema>;
export type BookAppointmentInput = z.infer<typeof bookAppointmentBodySchema>;
export type MarkSeenInput = z.infer<typeof markSeenBodySchema>;
export type CreateTriageNoteInput = z.infer<typeof createTriageNoteBodySchema>;
