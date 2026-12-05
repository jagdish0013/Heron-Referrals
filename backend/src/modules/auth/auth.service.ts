import crypto from 'node:crypto';

import { AppError } from '../../common/errors.js';
import { getPermissionsForRole, type Permission, type UserRole } from '../../common/permissions.js';
import { env } from '../../config/env.js';
import { sequelize } from '../../database/index.js';
import { Organisation, RefreshToken, User } from '../../database/models.js';
import {
  hashToken,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/jwt.js';
import { performDummyPasswordCheck, verifyPassword } from '../../utils/password.js';

import type { LoginInput, UpdateProfileInput } from './auth.schema.js';

export interface AuthenticatedUserProfile {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  userTimezone: string;
  organisationId: number;
  organisationName: string;
  organisationSlug: string;
  organisationTimezone: string;
  permissions: Permission[];
}

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
  user: AuthenticatedUserProfile;
}

function buildAuthenticatedProfile(
  user: User,
  organisation: Organisation,
): AuthenticatedUserProfile {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    role: user.role,
    userTimezone: user.timezone,
    organisationId: organisation.id,
    organisationName: organisation.name,
    organisationSlug: organisation.slug,
    organisationTimezone: organisation.timezone,
    permissions: getPermissionsForRole(user.role),
  };
}

async function issueTokensForUser(
  user: User,
  organisation: Organisation,
): Promise<AuthSessionResult> {
  const expiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));

  const refreshToken = await sequelize.transaction(async (transaction) => {
    const tokenRecord = await RefreshToken.create(
      {
        userId: user.id,
        organisationId: organisation.id,
        tokenHash: `pending-${crypto.randomBytes(16).toString('hex')}`,
        expiresAt,
      },
      { transaction },
    );

    const signed = signRefreshToken({
      sub: user.id,
      orgId: organisation.id,
      jti: tokenRecord.id,
    });

    await tokenRecord.update({ tokenHash: hashToken(signed) }, { transaction });
    return signed;
  });

  const accessToken = signAccessToken({
    sub: user.id,
    orgId: organisation.id,
    role: user.role,
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    user: buildAuthenticatedProfile(user, organisation),
  };
}

export async function loginWithCredentials(input: LoginInput): Promise<AuthSessionResult> {
  const slug = input.organisationSlug.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();

  const organisation = await Organisation.findOne({ where: { slug } });
  const user = organisation
    ? await User.findOne({
        where: {
          organisationId: organisation.id,
          email,
        },
      })
    : null;

  if (!organisation || !user) {
    await performDummyPasswordCheck(input.password);
    throw new AppError('Invalid organisation, email, or password', 401, 'INVALID_CREDENTIALS');
  }

  const passwordValid = await verifyPassword(input.password, user.passwordHash);
  if (!passwordValid) {
    throw new AppError('Invalid organisation, email, or password', 401, 'INVALID_CREDENTIALS');
  }

  if (!organisation.isActive || !user.isActive) {
    throw new AppError(
      'This account or organisation is currently inactive',
      403,
      'ACCOUNT_INACTIVE',
    );
  }

  user.lastLoginAt = new Date();
  await user.save();

  return issueTokensForUser(user, organisation);
}

export async function refreshAuthSession(rawRefreshToken: string): Promise<AuthSessionResult> {
  let payload;
  try {
    payload = verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
  }

  const presentedHash = hashToken(rawRefreshToken);
  const existingToken = await RefreshToken.findOne({
    where: {
      id: payload.jti,
      tokenHash: presentedHash,
    },
  });

  if (!existingToken) {
    throw new AppError('Refresh token is not recognized', 401, 'INVALID_REFRESH_TOKEN');
  }

  if (existingToken.revokedAt !== null) {
    await RefreshToken.update(
      { revokedAt: new Date() },
      {
        where: {
          userId: existingToken.userId,
          organisationId: existingToken.organisationId,
          revokedAt: null,
        },
      },
    );
    throw new AppError('Refresh token has been revoked', 401, 'TOKEN_REVOKED');
  }

  if (existingToken.expiresAt <= new Date()) {
    throw new AppError('Refresh token has expired', 401, 'REFRESH_TOKEN_EXPIRED');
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
    throw new AppError('Authenticated account is invalid or inactive', 401, 'UNAUTHORIZED');
  }

  const organisation = user.organisation;
  const expiresAt = new Date(Date.now() + parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN));

  const newRefreshToken = await sequelize.transaction(async (transaction) => {
    const now = new Date();
    const newTokenRecord = await RefreshToken.create(
      {
        userId: user.id,
        organisationId: organisation.id,
        tokenHash: `pending-${crypto.randomBytes(16).toString('hex')}`,
        expiresAt,
      },
      { transaction },
    );

    const signed = signRefreshToken({
      sub: user.id,
      orgId: organisation.id,
      jti: newTokenRecord.id,
    });

    await newTokenRecord.update({ tokenHash: hashToken(signed) }, { transaction });

    const [updatedCount] = await RefreshToken.update(
      {
        revokedAt: now,
        replacedByTokenId: newTokenRecord.id,
      },
      {
        where: {
          id: existingToken.id,
          revokedAt: null,
        },
        transaction,
      },
    );

    if (updatedCount === 0) {
      throw new AppError('Refresh token has already been used', 401, 'TOKEN_REVOKED');
    }

    return signed;
  });

  const accessToken = signAccessToken({
    sub: user.id,
    orgId: organisation.id,
    role: user.role,
  });

  return {
    accessToken,
    refreshToken: newRefreshToken,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN,
    user: buildAuthenticatedProfile(user, organisation),
  };
}

export async function logoutSession(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }

  const tokenHash = hashToken(rawRefreshToken);
  await RefreshToken.update(
    { revokedAt: new Date() },
    {
      where: {
        tokenHash,
        revokedAt: null,
      },
    },
  );
}

export async function updateOwnProfile(
  userId: number,
  organisationId: number,
  input: UpdateProfileInput,
): Promise<AuthenticatedUserProfile> {
  const user = await User.findOne({
    where: {
      id: userId,
      organisationId,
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
    throw new AppError('Authenticated account is invalid or inactive', 401, 'UNAUTHORIZED');
  }

  if (input.firstName !== undefined) {
    user.firstName = input.firstName;
  }
  if (input.lastName !== undefined) {
    user.lastName = input.lastName;
  }
  if (input.timezone !== undefined) {
    user.timezone = input.timezone;
  }

  await user.save();
  return buildAuthenticatedProfile(user, user.organisation);
}
