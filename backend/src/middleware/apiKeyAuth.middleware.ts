import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../common/errors.js';
import type { ApiKeyPermission } from '../modules/apiKeys/apiKey.model.js';
import { authenticateApiKeyToken, isApiKeyFormat } from '../modules/apiKeys/apiKey.service.js';
import { consumeApiKeyRateLimit } from '../modules/apiKeys/rateLimiter.js';
import type { AuditActorContext } from '../modules/audit/audit.service.js';

import { extractBearerToken, requireAuth } from './auth.middleware.js';

function extractApiKeyCredential(req: Request): string | null {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim().length > 0) {
    return headerKey.trim();
  }

  const token = extractBearerToken(req.headers.authorization);
  if (token && isApiKeyFormat(token)) {
    return token.trim();
  }

  return null;
}

async function authenticateAndRateLimitApiKey(
  req: Request,
  res: Response,
  rawKey: string,
): Promise<void> {
  const verified = await authenticateApiKeyToken(rawKey);
  req.apiKeyAuth = {
    apiKeyId: verified.apiKeyId,
    organisationId: verified.organisationId,
    keyPrefix: verified.keyPrefix,
    permission: verified.permission,
  };

  const rateResult = await consumeApiKeyRateLimit(verified.apiKeyId);
  res.setHeader('X-RateLimit-Limit', String(rateResult.limit));
  res.setHeader('X-RateLimit-Remaining', String(rateResult.remaining));
  res.setHeader('X-RateLimit-Reset', String(rateResult.resetEpochSeconds));
  res.setHeader('X-Api-Key-Prefix', verified.keyPrefix);

  if (!rateResult.allowed) {
    res.setHeader('Retry-After', String(rateResult.retryAfterSeconds));
    throw new AppError(
      'API key rate limit exceeded. Please retry later.',
      429,
      'RATE_LIMIT_EXCEEDED',
    );
  }
}

export function requireJwtOrApiKey(requiredApiKeyPermission: ApiKeyPermission) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const apiKeyCandidate = extractApiKeyCredential(req);
      if (apiKeyCandidate !== null) {
        await authenticateAndRateLimitApiKey(req, res, apiKeyCandidate);
        if (
          requiredApiKeyPermission === 'READ_WRITE' &&
          req.apiKeyAuth?.permission !== 'READ_WRITE'
        ) {
          next(
            new AppError(
              'API key lacks READ_WRITE permission for this operation',
              403,
              'FORBIDDEN',
            ),
          );
          return;
        }
        next();
        return;
      }

      await requireAuth(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}

export function buildAuditActorFromRequest(req: Request): AuditActorContext {
  const ipAddress = req.ip || null;
  const userAgentHeader = req.headers['user-agent'];
  const userAgent = typeof userAgentHeader === 'string' ? userAgentHeader : null;

  if (req.apiKeyAuth) {
    return {
      actorType: 'API_KEY',
      actorUserId: null,
      actorApiKeyId: req.apiKeyAuth.apiKeyId,
      ipAddress,
      userAgent,
    };
  }

  if (req.auth) {
    return {
      actorType: 'USER',
      actorUserId: req.auth.userId,
      actorApiKeyId: null,
      ipAddress,
      userAgent,
    };
  }

  return {
    actorType: 'SYSTEM',
    actorUserId: null,
    actorApiKeyId: null,
    ipAddress,
    userAgent,
  };
}
