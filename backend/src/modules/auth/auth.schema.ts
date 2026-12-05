import { z } from 'zod';

import { timezoneSchema } from '../../common/schemas.js';

export const loginBodySchema = z
  .object({
    organisationSlug: z.string().trim().min(1, 'Organisation identifier is required').max(80),
    email: z.string().trim().email('Valid email address is required').max(255),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const updateProfileBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type LoginInput = z.infer<typeof loginBodySchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileBodySchema>;
