import crypto from 'node:crypto';

import jwt, { type SignOptions } from 'jsonwebtoken';

import { parseSafeDbInteger } from '../common/identifiers.js';
import { ROLES, type UserRole } from '../common/permissions.js';
import { env } from '../config/env.js';

export interface AccessTokenPayload {
  sub: number;
  orgId: number;
  role: UserRole;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: number;
  orgId: number;
  jti: number;
  type: 'refresh';
}

function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function parseDurationToMs(duration: string): number {
  const match = /^(\d+)([smhd])$/.exec(duration.trim());
  if (!match) {
    throw new Error(`Unsupported duration format: ${duration}`);
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  const multiplier = unit ? multipliers[unit] : undefined;
  if (!multiplier) {
    throw new Error(`Unsupported duration unit in: ${duration}`);
  }
  return amount * multiplier;
}

export function signAccessToken(payload: Omit<AccessTokenPayload, 'type'>): string {
  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign({ ...payload, type: 'access' }, env.JWT_ACCESS_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (typeof decoded === 'string') {
    throw new Error('Invalid access token payload');
  }
  const record = decoded as Record<string, unknown>;
  if (record.type !== 'access' || !isUserRole(record.role)) {
    throw new Error('Malformed access token claims');
  }
  return {
    sub: parseSafeDbInteger(record.sub, 'sub'),
    orgId: parseSafeDbInteger(record.orgId, 'orgId'),
    role: record.role,
    type: 'access',
  };
}

export function signRefreshToken(payload: Omit<RefreshTokenPayload, 'type'>): string {
  const options: SignOptions = {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign({ ...payload, type: 'refresh' }, env.JWT_REFRESH_SECRET, options);
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET);
  if (typeof decoded === 'string') {
    throw new Error('Invalid refresh token payload');
  }
  const record = decoded as Record<string, unknown>;
  if (record.type !== 'refresh') {
    throw new Error('Malformed refresh token claims');
  }
  return {
    sub: parseSafeDbInteger(record.sub, 'sub'),
    orgId: parseSafeDbInteger(record.orgId, 'orgId'),
    jti: parseSafeDbInteger(record.jti, 'jti'),
    type: 'refresh',
  };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
