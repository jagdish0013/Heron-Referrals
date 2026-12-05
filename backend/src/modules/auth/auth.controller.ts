import type { CookieOptions, NextFunction, Request, Response } from 'express';

import { AppError } from '../../common/errors.js';
import { env } from '../../config/env.js';
import { parseDurationToMs } from '../../utils/jwt.js';

import type { LoginInput, UpdateProfileInput } from './auth.schema.js';
import {
  loginWithCredentials,
  logoutSession,
  refreshAuthSession,
  updateOwnProfile,
} from './auth.service.js';

const REFRESH_COOKIE_NAME = 'heron_refresh_token';

function getRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/api/v1/auth',
    maxAge: parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN),
  };
}

function getClearRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/api/v1/auth',
  };
}

function extractRefreshTokenFromCookies(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const cookieValue = cookies?.[REFRESH_COOKIE_NAME];
  return typeof cookieValue === 'string' && cookieValue.length > 0 ? cookieValue : undefined;
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const input = req.body as LoginInput;
    const session = await loginWithCredentials(input);

    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, getRefreshCookieOptions());
    res.status(200).json({
      accessToken: session.accessToken,
      expiresIn: session.expiresIn,
      user: session.user,
    });
  } catch (error) {
    next(error);
  }
}

export async function refreshController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawRefreshToken = extractRefreshTokenFromCookies(req);
    if (!rawRefreshToken) {
      next(new AppError('Refresh token cookie is required', 401, 'REFRESH_TOKEN_MISSING'));
      return;
    }

    const session = await refreshAuthSession(rawRefreshToken);

    res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, getRefreshCookieOptions());
    res.status(200).json({
      accessToken: session.accessToken,
      expiresIn: session.expiresIn,
      user: session.user,
    });
  } catch (error) {
    next(error);
  }
}

export async function logoutController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawRefreshToken = extractRefreshTokenFromCookies(req);
    await logoutSession(rawRefreshToken);

    res.clearCookie(REFRESH_COOKIE_NAME, getClearRefreshCookieOptions());
    res.status(200).json({
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
}

export function getMeController(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    return;
  }

  res.status(200).json({
    user: {
      id: req.auth.userId,
      firstName: req.auth.firstName,
      lastName: req.auth.lastName,
      email: req.auth.email,
      role: req.auth.role,
      userTimezone: req.auth.userTimezone,
      organisationId: req.auth.organisationId,
      organisationName: req.auth.organisationName,
      organisationSlug: req.auth.organisationSlug,
      organisationTimezone: req.auth.organisationTimezone,
      permissions: req.auth.permissions,
    },
  });
}

export async function updateMeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.auth) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }
    const input = req.body as UpdateProfileInput;
    const user = await updateOwnProfile(req.auth.userId, req.auth.organisationId, input);
    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
}
