import { Op, type Transaction, type WhereOptions } from 'sequelize';

import { decodeKeysetCursor, encodeKeysetCursor } from '../../common/identifiers.js';
import { ApiKey, AuditLog, User } from '../../database/models.js';

import type { AuditActorType, AuditEntityType } from './auditLog.model.js';

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'secret',
  'signingsecret',
  'signingsecretencrypted',
  'token',
  'refreshtoken',
  'accesstoken',
  'apikey',
  'plaintextkey',
  'keyhash',
  'triagenotes',
  'notecontent',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

function sanitizeAuditPayload(
  value: Record<string, unknown> | null | undefined,
  entityType: AuditEntityType,
): Record<string, unknown> | null {
  if (!value) {
    return null;
  }

  const cleanObject = (input: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(input)) {
      const normalized = key.toLowerCase();
      if (REDACTED_KEYS.has(normalized)) {
        continue;
      }
      if (entityType === 'TRIAGE_NOTE' && (normalized === 'content' || normalized === 'note')) {
        continue;
      }
      if (entry instanceof Date) {
        out[key] = entry.toISOString();
      } else if (Array.isArray(entry)) {
        out[key] = entry.map((item: unknown) => (isPlainObject(item) ? cleanObject(item) : item));
      } else if (isPlainObject(entry)) {
        out[key] = cleanObject(entry);
      } else {
        out[key] = entry;
      }
    }
    return out;
  };

  return cleanObject(value);
}

export interface AuditActorContext {
  actorType: AuditActorType;
  actorUserId?: number | null;
  actorApiKeyId?: number | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface RecordAuditLogInput {
  organisationId: number;
  actor: AuditActorContext;
  entityType: AuditEntityType;
  entityId: number;
  action: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}

export async function recordAuditLog(
  input: RecordAuditLogInput,
  transaction?: Transaction,
): Promise<AuditLog> {
  const sanitizedBefore = sanitizeAuditPayload(input.beforeData, input.entityType);
  const sanitizedAfter = sanitizeAuditPayload(input.afterData, input.entityType);
  const sanitizedMeta = sanitizeAuditPayload(input.metadata, input.entityType);

  return AuditLog.create(
    {
      organisationId: input.organisationId,
      actorType: input.actor.actorType,
      actorUserId: input.actor.actorUserId ?? null,
      actorApiKeyId: input.actor.actorApiKeyId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      beforeData: sanitizedBefore,
      afterData: sanitizedAfter,
      metadata: sanitizedMeta,
      ipAddress: input.actor.ipAddress ? input.actor.ipAddress.slice(0, 64) : null,
      userAgent: input.actor.userAgent ? input.actor.userAgent.slice(0, 512) : null,
    },
    { transaction },
  );
}

export interface AuditLogDto {
  id: number;
  organisationId: number;
  actorType: AuditActorType;
  actorUserId: number | null;
  actorUser: {
    id: number;
    fullName: string;
    email: string;
    role: string;
  } | null;
  actorApiKeyId: number | null;
  actorApiKey: {
    id: number;
    name: string;
    keyPrefix: string;
    permission: string;
  } | null;
  entityType: AuditEntityType;
  entityId: number;
  action: string;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface ListAuditLogsQuery {
  entityType?: AuditEntityType;
  entityId?: number;
  actorType?: AuditActorType;
  actorUserId?: number;
  actorApiKeyId?: number;
  action?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit: number;
}

export interface ListAuditLogsResult {
  data: AuditLogDto[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
  };
}

export async function listOrganisationAuditLogs(
  organisationId: number,
  query: ListAuditLogsQuery,
): Promise<ListAuditLogsResult> {
  const andConditions: WhereOptions<AuditLog>[] = [{ organisationId }];

  if (query.entityType) {
    andConditions.push({ entityType: query.entityType });
  }
  if (query.entityId) {
    andConditions.push({ entityId: query.entityId });
  }
  if (query.actorType) {
    andConditions.push({ actorType: query.actorType });
  }
  if (query.actorUserId) {
    andConditions.push({ actorUserId: query.actorUserId });
  }
  if (query.actorApiKeyId) {
    andConditions.push({ actorApiKeyId: query.actorApiKeyId });
  }
  if (query.action) {
    andConditions.push({ action: query.action.trim().toUpperCase() });
  }
  if (query.from) {
    andConditions.push({ createdAt: { [Op.gte]: new Date(query.from) } });
  }
  if (query.to) {
    andConditions.push({ createdAt: { [Op.lte]: new Date(query.to) } });
  }

  if (query.cursor) {
    const decoded = decodeKeysetCursor(query.cursor, 'audit');
    andConditions.push({
      [Op.or]: [
        { createdAt: { [Op.lt]: decoded.timestamp } },
        {
          [Op.and]: [{ createdAt: decoded.timestamp }, { id: { [Op.lt]: decoded.id } }],
        },
      ],
    });
  }

  const rows = await AuditLog.findAll({
    where: { [Op.and]: andConditions },
    include: [
      {
        model: User,
        as: 'actorUser',
        required: false,
        attributes: ['id', 'firstName', 'lastName', 'email', 'role'],
      },
      {
        model: ApiKey,
        as: 'actorApiKey',
        required: false,
        attributes: ['id', 'name', 'keyPrefix', 'permission'],
      },
    ],
    order: [
      ['createdAt', 'DESC'],
      ['id', 'DESC'],
    ],
    limit: query.limit + 1,
  });

  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeKeysetCursor({
          timestamp: lastRow.createdAt.toISOString(),
          id: lastRow.id,
          mode: 'audit',
        })
      : null;

  return {
    data: pageRows.map((entry) => ({
      id: entry.id,
      organisationId: entry.organisationId,
      actorType: entry.actorType,
      actorUserId: entry.actorUserId,
      actorUser: entry.actorUser
        ? {
            id: entry.actorUser.id,
            fullName: `${entry.actorUser.firstName} ${entry.actorUser.lastName}`,
            email: entry.actorUser.email,
            role: entry.actorUser.role,
          }
        : null,
      actorApiKeyId: entry.actorApiKeyId,
      actorApiKey: entry.actorApiKey
        ? {
            id: entry.actorApiKey.id,
            name: entry.actorApiKey.name,
            keyPrefix: entry.actorApiKey.keyPrefix,
            permission: entry.actorApiKey.permission,
          }
        : null,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      beforeData: entry.beforeData,
      afterData: entry.afterData,
      metadata: entry.metadata,
      ipAddress: entry.ipAddress,
      userAgent: entry.userAgent,
      createdAt: entry.createdAt.toISOString(),
    })),
    pagination: {
      limit: query.limit,
      hasMore,
      nextCursor,
    },
  };
}
