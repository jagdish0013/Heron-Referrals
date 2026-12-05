import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { parseSafeDbInteger } from '../../common/identifiers.js';
import { buildAuditActorFromRequest } from '../../middleware/apiKeyAuth.middleware.js';
import { getAuthenticatedTenantId } from '../../middleware/auth.middleware.js';

import type { CreateApiKeyBody } from './apiKey.schema.js';
import {
  createOrganisationApiKey,
  getOrganisationApiKeyById,
  listOrganisationApiKeys,
  revokeOrganisationApiKey,
} from './apiKey.service.js';

export async function createApiKeyController(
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

    const body = req.body as CreateApiKeyBody;
    const actor = {
      ...buildAuditActorFromRequest(req),
      actorUserId: req.auth.userId,
    };

    const result = await createOrganisationApiKey(organisationId, actor, body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listApiKeysController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const data = await listOrganisationApiKeys(organisationId);
    res.status(200).json({ data });
  } catch (error) {
    next(error);
  }
}

export async function getApiKeyController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const organisationId = getAuthenticatedTenantId(req);
    const apiKeyId = parseSafeDbInteger(req.params.id, 'apiKeyId');
    const apiKey = await getOrganisationApiKeyById(organisationId, apiKeyId);
    res.status(200).json({ apiKey });
  } catch (error) {
    next(error);
  }
}

export async function revokeApiKeyController(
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

    const apiKeyId = parseSafeDbInteger(req.params.id, 'apiKeyId');
    const actor = {
      ...buildAuditActorFromRequest(req),
      actorUserId: req.auth.userId,
    };

    const apiKey = await revokeOrganisationApiKey(organisationId, apiKeyId, actor);
    res.status(200).json({ apiKey });
  } catch (error) {
    next(error);
  }
}
