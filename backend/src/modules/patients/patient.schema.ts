import { z } from 'zod';

import { idParamSchema } from '../../common/identifiers.js';
import { dobSchema, mrnSchema } from '../../common/schemas.js';

export const patientIdParamsSchema = idParamSchema('patient ID');

export const listPatientsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(120).optional(),
  hasMrn: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

export const createPatientBodySchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(200),
    dateOfBirth: dobSchema,
    mrn: mrnSchema.nullable().optional(),
  })
  .strict();

export const updatePatientBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(200).optional(),
    dateOfBirth: dobSchema.optional(),
    mrn: mrnSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type ListPatientsQuery = z.infer<typeof listPatientsQuerySchema>;
export type CreatePatientInput = z.infer<typeof createPatientBodySchema>;
export type UpdatePatientInput = z.infer<typeof updatePatientBodySchema>;
