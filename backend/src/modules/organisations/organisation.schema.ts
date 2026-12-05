import { z } from 'zod';

import { timezoneSchema } from '../../common/schemas.js';

export const updateOrganisationBodySchema = z
  .object({
    name: z.string().trim().min(2, 'Organisation name is too short').max(150).optional(),
    timezone: timezoneSchema.optional(),
    urgentDeadlineHours: z.coerce.number().int().min(1).max(720).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export type UpdateOrganisationInput = z.infer<typeof updateOrganisationBodySchema>;
