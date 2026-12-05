import { z } from 'zod';

import { idParamSchema } from '../../common/identifiers.js';
import { ROLES } from '../../common/permissions.js';
import { timezoneSchema } from '../../common/schemas.js';

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters');

export const userIdParamsSchema = idParamSchema('user ID');

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().max(120).optional(),
  role: z.enum(ROLES).optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
});

export const createUserBodySchema = z
  .object({
    firstName: z.string().trim().min(1, 'First name is required').max(100),
    lastName: z.string().trim().min(1, 'Last name is required').max(100),
    email: z.string().trim().email('Invalid email address').max(255).toLowerCase(),
    password: passwordSchema,
    role: z.enum(ROLES),
    timezone: timezoneSchema.default('UTC'),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateUserBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().email('Invalid email address').max(255).toLowerCase().optional(),
    role: z.enum(ROLES).optional(),
    timezone: timezoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const updateUserStatusBodySchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type CreateUserInput = z.infer<typeof createUserBodySchema>;
export type UpdateUserInput = z.infer<typeof updateUserBodySchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusBodySchema>;
