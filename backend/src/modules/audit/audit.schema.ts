import { z } from 'zod';

import { positiveIntIdSchema } from '../../common/identifiers.js';

import { AUDIT_ACTOR_TYPES, AUDIT_ENTITY_TYPES } from './auditLog.model.js';

export const listAuditLogsQuerySchema = z.object({
  entityType: z.enum(AUDIT_ENTITY_TYPES).optional(),
  entityId: positiveIntIdSchema('entityId').optional(),
  actorType: z.enum(AUDIT_ACTOR_TYPES).optional(),
  actorUserId: positiveIntIdSchema('actorUserId').optional(),
  actorApiKeyId: positiveIntIdSchema('actorApiKeyId').optional(),
  action: z.string().trim().min(1).max(64).optional(),
  from: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'from must be a valid ISO date/time')
    .optional(),
  to: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'to must be a valid ISO date/time')
    .optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListAuditLogsQueryInput = z.infer<typeof listAuditLogsQuerySchema>;
