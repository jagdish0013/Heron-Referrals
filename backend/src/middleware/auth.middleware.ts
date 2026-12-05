import type { NextFunction, Request, Response } from 'express';

import { AppError } from '../common/errors.js';
import {
  getPermissionsForRole,
  hasPermission,
  type Permission,
  type UserRole,
} from '../common/permissions.js';
import { Organisation, User } from '../database/models.js';
import { verifyAccessToken } from '../utils/jwt.js';

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const [scheme, token] = authorizationHeader.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return null;
  }
  return token;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      next(new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN'));
      return;
    }

    const user = await User.findOne({
      where: {
        id: payload.sub,
        organisationId: payload.orgId,
      },
      include: [
        {
          model: Organisation,
          as: 'organisation',
          required: true,
        },
      ],
    });

    if (!user || !user.organisation || !user.isActive || !user.organisation.isActive) {
      next(new AppError('Authenticated account is invalid or inactive', 401, 'UNAUTHORIZED'));
      return;
    }

    req.auth = {
      userId: user.id,
      organisationId: user.organisationId,
      role: user.role,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      userTimezone: user.timezone,
      organisationName: user.organisation.name,
      organisationSlug: user.organisation.slug,
      organisationTimezone: user.organisation.timezone,
      permissions: getPermissionsForRole(user.role),
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requireTenantContext(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth?.organisationId) {
    next(new AppError('Organisation context is required', 401, 'UNAUTHORIZED'));
    return;
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(new AppError('Insufficient role permissions', 403, 'FORBIDDEN'));
      return;
    }
    next();
  };
}

export function requirePermission(...requiredPermissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const role = req.auth.role;
    const allowed = requiredPermissions.every((permission) => hasPermission(role, permission));
    if (!allowed) {
      next(new AppError('Insufficient permissions for this action', 403, 'FORBIDDEN'));
      return;
    }
    next();
  };
}

export function getAuthenticatedTenantId(req: Request): number {
  if (!req.auth?.organisationId) {
    throw new AppError('Organisation context is required', 401, 'UNAUTHORIZED');
  }
  return req.auth.organisationId;
}
