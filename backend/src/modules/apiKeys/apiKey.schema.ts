import { z } from 'zod';

import { idParamSchema } from '../../common/identifiers.js';

import { API_KEY_PERMISSIONS } from './apiKey.model.js';

export const apiKeyIdParamsSchema = idParamSchema('API key ID');

export const createApiKeyBodySchema = z.object({
  name: z.string().trim().min(2).max(120),
  permission: z.enum(API_KEY_PERMISSIONS),
  expiresAt: z.string().datetime().optional(),
});

export type CreateApiKeyBody = z.infer<typeof createApiKeyBodySchema>;
