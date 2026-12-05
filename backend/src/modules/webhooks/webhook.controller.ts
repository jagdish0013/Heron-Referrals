import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { buildAuditActorFromRequest } from '../../middleware/apiKeyAuth.middleware.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type {
  CreateWebhookBody,
  ListWebhookDeliveriesQuery,
  UpdateWebhookBody,
} from './webhook.schema.js';
import {
  createWebhookSubscription,
  deleteWebhookSubscription,
  getWebhookSubscriptionById,
  listOrganisationWebhookDeliveries,
  listWebhookSubscriptions,
  retryOrganisationWebhookDelivery,
  rotateWebhookSigningSecret,
  updateWebhookSubscription,
} from './webhook.service.js';

export async function createWebhookController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const body = req.body as CreateWebhookBody;
    const result = await createWebhookSubscription(
      organisationId,
      { ...buildAuditActorFromRequest(req), actorUserId: req.auth.userId },
      body,
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listWebhooksController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const data = await listWebhookSubscriptions(organisationId);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
}

export async function getWebhookController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const webhookId = parseSafeDbInteger(req.params.id, 'webhookId');
    const webhook = await getWebhookSubscriptionById(organisationId, webhookId);
    res.status(200).json({ webhook });
  } catch (error) {
    next(error);
  }
}

export async function updateWebhookController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const webhookId = parseSafeDbInteger(req.params.id, 'webhookId');
    const body = req.body as UpdateWebhookBody;
    const webhook = await updateWebhookSubscription(
      organisationId,
      webhookId,
      { ...buildAuditActorFromRequest(req), actorUserId: req.auth.userId },
      body,
    );
    res.status(200).json({ webhook });
  } catch (error) {
    next(error);
  }
}

export async function rotateWebhookSecretController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const webhookId = parseSafeDbInteger(req.params.id, 'webhookId');
    const result = await rotateWebhookSigningSecret(organisationId, webhookId, {
      ...buildAuditActorFromRequest(req),
      actorUserId: req.auth.userId,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function deleteWebhookController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const webhookId = parseSafeDbInteger(req.params.id, 'webhookId');
    await deleteWebhookSubscription(organisationId, webhookId, {
      ...buildAuditActorFromRequest(req),
      actorUserId: req.auth.userId,
    });
    res.status(200).json({ deleted: true });
  } catch (error) {
    next(error);
  }
}

export async function listWebhookDeliveriesController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const query = req.query as unknown as ListWebhookDeliveriesQuery;
    const data = await listOrganisationWebhookDeliveries(organisationId, query);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
}

export async function retryWebhookDeliveryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const deliveryId = parseSafeDbInteger(req.params.id, 'deliveryId');
    const delivery = await retryOrganisationWebhookDelivery(organisationId, deliveryId, {
      ...buildAuditActorFromRequest(req),
      actorUserId: req.auth.userId,
    });
    res.status(200).json({ delivery });
  } catch (error) {
    next(error);
  }
}
