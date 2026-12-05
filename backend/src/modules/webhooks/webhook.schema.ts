import { z } from 'zod';

import { idParamSchema, positiveIntIdSchema } from '../../common/identifiers.js';

import { WEBHOOK_DELIVERY_STATUSES } from './webhookDelivery.model.js';
import { WEBHOOK_EVENT_TYPES } from './webhookSubscription.model.js';

export const webhookIdParamsSchema = idParamSchema('webhook ID');

export const createWebhookBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    targetUrl: z.string().trim().url().max(512),
    events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1),
    isEnabled: z.boolean().optional().default(true),
  })
  .strict();

export const updateWebhookBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    targetUrl: z.string().trim().url().max(512).optional(),
    events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1).optional(),
    isEnabled: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one webhook field must be provided',
  });

export const listWebhookDeliveriesQuerySchema = z.object({
  subscriptionId: positiveIntIdSchema('subscriptionId').optional(),
  status: z.enum(WEBHOOK_DELIVERY_STATUSES).optional(),
  eventType: z.enum(WEBHOOK_EVENT_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type CreateWebhookBody = z.infer<typeof createWebhookBodySchema>;
export type UpdateWebhookBody = z.infer<typeof updateWebhookBodySchema>;
export type ListWebhookDeliveriesQuery = z.infer<typeof listWebhookDeliveriesQuerySchema>;
