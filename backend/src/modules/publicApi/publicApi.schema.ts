import { z } from 'zod';

import { REFERRAL_STATES } from '../referrals/referral.types.js';

export const publicListReferralsQuerySchema = z.object({
  status: z.enum(REFERRAL_STATES).optional(),
  changedSince: z
    .string()
    .trim()
    .refine(
      (value) => !Number.isNaN(Date.parse(value)),
      'changedSince must be a valid ISO-8601 timestamp',
    )
    .optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const publicCreateReferralBodySchema = z.object({
  externalReference: z.string().trim().min(1).max(128).optional(),
});

export const publicMarkSeenBodySchema = z
  .object({
    appointmentReference: z
      .string()
      .trim()
      .min(1, 'Appointment reference is required')
      .max(120)
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9\-_/. ]{0,119}$/,
        'Appointment reference contains invalid characters',
      ),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .strict();

export type PublicListReferralsQuery = z.infer<typeof publicListReferralsQuerySchema>;
export type PublicMarkSeenBody = z.infer<typeof publicMarkSeenBodySchema>;
