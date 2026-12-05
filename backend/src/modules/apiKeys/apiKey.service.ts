import crypto from 'node:crypto';

import { AppError } from '../../common/errors.js';
import { sequelize } from '../../database/index.js';
import { ApiKey, Organisation, User } from '../../database/models.js';
import { type AuditActorContext, recordAuditLog } from '../audit/audit.service.js';

import type { ApiKeyPermission } from './apiKey.model.js';

export interface ApiKeyDto {
  id: number;
  organisationId: number;
  name: string;
  keyPrefix: string;
  permission: ApiKeyPermission;
  createdByUserId: number;
  createdByName: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedByUserId: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface CreateApiKeyInput {
  name: string;
  permission: ApiKeyPermission;
  expiresAt?: string;
}

export interface CreateApiKeyResult {
  apiKey: ApiKeyDto;
  plaintextKey: string;
}

export function isApiKeyFormat(token: string): boolean {
  return /^hrn_(ro|rw)_[0-9a-f]{8}_[A-Za-z0-9_-]{32,}$/.test(token);
}

function hashApiKey(plaintextKey: string): string {
  return crypto.createHash('sha256').update(plaintextKey).digest('hex');
}

function generatePlaintextApiKey(permission: ApiKeyPermission): {
  plaintextKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const typeTag = permission === 'READ_WRITE' ? 'rw' : 'ro';
  const prefixId = crypto.randomBytes(4).toString('hex');
  const secretPart = crypto.randomBytes(32).toString('base64url');
  const keyPrefix = `hrn_${typeTag}_${prefixId}`;
  const plaintextKey = `${keyPrefix}_${secretPart}`;
  return {
    plaintextKey,
    keyPrefix,
    keyHash: hashApiKey(plaintextKey),
  };
}

function toApiKeyDto(key: ApiKey): ApiKeyDto {
  const now = Date.now();
  const isExpired = key.expiresAt !== null && key.expiresAt.getTime() <= now;
  return {
    id: key.id,
    organisationId: key.organisationId,
    name: key.name,
    keyPrefix: key.keyPrefix,
    permission: key.permission,
    createdByUserId: key.createdByUserId,
    createdByName: key.createdBy ? `${key.createdBy.firstName} ${key.createdBy.lastName}` : null,
    lastUsedAt: key.lastUsedAt ? key.lastUsedAt.toISOString() : null,
    expiresAt: key.expiresAt ? key.expiresAt.toISOString() : null,
    revokedAt: key.revokedAt ? key.revokedAt.toISOString() : null,
    revokedByUserId: key.revokedByUserId,
    isActive: key.revokedAt === null && !isExpired,
    createdAt: key.createdAt.toISOString(),
  };
}

export async function createOrganisationApiKey(
  organisationId: number,
  actor: AuditActorContext & { actorUserId: number },
  input: CreateApiKeyInput,
): Promise<CreateApiKeyResult> {
  let expiresAtDate: Date | null = null;
  if (input.expiresAt) {
    expiresAtDate = new Date(input.expiresAt);
    if (Number.isNaN(expiresAtDate.getTime()) || expiresAtDate.getTime() <= Date.now()) {
      throw new AppError('expiresAt must be a valid future ISO timestamp', 400, 'VALIDATION_ERROR');
    }
  }

  const generated = generatePlaintextApiKey(input.permission);

  const created = await sequelize.transaction(async (transaction) => {
    const apiKey = await ApiKey.create(
      {
        organisationId,
        name: input.name.trim(),
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        permission: input.permission,
        createdByUserId: actor.actorUserId,
        expiresAt: expiresAtDate,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'API_KEY',
        entityId: apiKey.id,
        action: 'CREATED',
        afterData: {
          name: apiKey.name,
          keyPrefix: apiKey.keyPrefix,
          permission: apiKey.permission,
          expiresAt: apiKey.expiresAt ? apiKey.expiresAt.toISOString() : null,
        },
      },
      transaction,
    );

    return apiKey;
  });

  const hydrated = await ApiKey.findByPk(created.id, {
    include: [{ model: User, as: 'createdBy', attributes: ['id', 'firstName', 'lastName'] }],
  });

  return {
    apiKey: toApiKeyDto(hydrated ?? created),
    plaintextKey: generated.plaintextKey,
  };
}

export async function listOrganisationApiKeys(organisationId: number): Promise<ApiKeyDto[]> {
  const keys = await ApiKey.findAll({
    where: { organisationId },
    include: [{ model: User, as: 'createdBy', attributes: ['id', 'firstName', 'lastName'] }],
    order: [['createdAt', 'DESC']],
  });

  return keys.map(toApiKeyDto);
}

export async function getOrganisationApiKeyById(
  organisationId: number,
  apiKeyId: number,
): Promise<ApiKeyDto> {
  const apiKey = await ApiKey.findOne({
    where: { id: apiKeyId, organisationId },
    include: [{ model: User, as: 'createdBy', attributes: ['id', 'firstName', 'lastName'] }],
  });

  if (!apiKey) {
    throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
  }

  return toApiKeyDto(apiKey);
}

export async function revokeOrganisationApiKey(
  organisationId: number,
  apiKeyId: number,
  actor: AuditActorContext & { actorUserId: number },
): Promise<ApiKeyDto> {
  await sequelize.transaction(async (transaction) => {
    const apiKey = await ApiKey.findOne({
      where: { id: apiKeyId, organisationId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!apiKey) {
      throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
    }

    if (apiKey.revokedAt) {
      throw new AppError('API key has already been revoked', 409, 'API_KEY_ALREADY_REVOKED');
    }

    const revokedAt = new Date();
    await apiKey.update(
      {
        revokedAt,
        revokedByUserId: actor.actorUserId,
      },
      { transaction },
    );

    await recordAuditLog(
      {
        organisationId,
        actor,
        entityType: 'API_KEY',
        entityId: apiKey.id,
        action: 'REVOKED',
        beforeData: { revokedAt: null },
        afterData: { revokedAt: revokedAt.toISOString(), revokedByUserId: actor.actorUserId },
      },
      transaction,
    );
  });

  return getOrganisationApiKeyById(organisationId, apiKeyId);
}

export interface VerifiedApiKeyContext {
  apiKeyId: number;
  organisationId: number;
  keyPrefix: string;
  permission: ApiKeyPermission;
}

export async function authenticateApiKeyToken(
  plaintextKey: string,
): Promise<VerifiedApiKeyContext> {
  if (!isApiKeyFormat(plaintextKey)) {
    throw new AppError('Invalid API key', 401, 'INVALID_API_KEY');
  }

  const digest = hashApiKey(plaintextKey);
  const apiKey = await ApiKey.findOne({
    where: { keyHash: digest },
    include: [{ model: Organisation, as: 'organisation', required: true }],
  });

  if (!apiKey || !apiKey.organisation || !apiKey.organisation.isActive) {
    throw new AppError('Invalid API key', 401, 'INVALID_API_KEY');
  }

  if (apiKey.revokedAt) {
    throw new AppError('API key has been revoked', 401, 'API_KEY_REVOKED');
  }

  if (apiKey.expiresAt && apiKey.expiresAt.getTime() <= Date.now()) {
    throw new AppError('API key has expired', 401, 'API_KEY_EXPIRED');
  }

  await apiKey.update({ lastUsedAt: new Date() });

  return {
    apiKeyId: apiKey.id,
    organisationId: apiKey.organisationId,
    keyPrefix: apiKey.keyPrefix,
    permission: apiKey.permission,
  };
}
