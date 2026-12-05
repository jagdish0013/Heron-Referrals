import { DataTypes, type Model } from 'sequelize';
import { z } from 'zod';

import { AppError } from './errors.js';

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const POSITIVE_INT_STRING_REGEX = /^[1-9]\d*$/;

export function parseSafeDbInteger(value: unknown, fieldName = 'id'): number {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new AppError(
        `Invalid ${fieldName}: expected a positive safe integer`,
        400,
        'INVALID_ID',
      );
    }
    return value;
  }

  if (typeof value === 'bigint') {
    if (value <= 0n || value > MAX_SAFE_BIGINT) {
      throw new AppError(
        `${fieldName} exceeds JavaScript safe integer range`,
        500,
        'INTEGER_PRECISION_OVERFLOW',
      );
    }
    return Number(value);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!POSITIVE_INT_STRING_REGEX.test(trimmed)) {
      throw new AppError(`Invalid ${fieldName} format`, 400, 'INVALID_ID');
    }
    const big = BigInt(trimmed);
    if (big > MAX_SAFE_BIGINT) {
      throw new AppError(
        `${fieldName} exceeds JavaScript safe integer range`,
        500,
        'INTEGER_PRECISION_OVERFLOW',
      );
    }
    return Number(big);
  }

  throw new AppError(`Invalid ${fieldName} type`, 400, 'INVALID_ID');
}

export function parseNullableSafeDbInteger(value: unknown, fieldName = 'id'): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  return parseSafeDbInteger(value, fieldName);
}

export function parseSafeDbIntegerArray(value: unknown, fieldName = 'ids'): number[] | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    return null;
  }
  return value.map((item) => parseSafeDbInteger(item, fieldName));
}

export function positiveIntIdSchema(label = 'ID') {
  return z.preprocess(
    (value) => {
      if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0 ? value : NaN;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!POSITIVE_INT_STRING_REGEX.test(trimmed)) {
          return NaN;
        }
        const big = BigInt(trimmed);
        return big <= MAX_SAFE_BIGINT ? Number(big) : NaN;
      }
      return NaN;
    },
    z
      .number({ invalid_type_error: `Invalid ${label} format` })
      .int()
      .positive(),
  );
}

export function idParamSchema(label = 'ID') {
  return z.object({
    id: positiveIntIdSchema(label),
  });
}

export function bigIntPrimaryKey() {
  return {
    type: DataTypes.BIGINT,
    primaryKey: true,
    autoIncrement: true,
    get(this: Model): number {
      const raw: unknown = this.getDataValue('id');
      if (raw === null || raw === undefined) {
        return raw as unknown as number;
      }
      return parseSafeDbInteger(raw, 'id');
    },
  };
}

export function bigIntForeignKey(columnKey: string) {
  return {
    type: DataTypes.BIGINT,
    allowNull: false as const,
    get(this: Model): number {
      const raw: unknown = this.getDataValue(columnKey);
      if (raw === null || raw === undefined) {
        return raw as unknown as number;
      }
      return parseSafeDbInteger(raw, columnKey);
    },
  };
}

export function bigIntNullableForeignKey(columnKey: string) {
  return {
    type: DataTypes.BIGINT,
    allowNull: true as const,
    get(this: Model): number | null {
      const raw: unknown = this.getDataValue(columnKey);
      if (raw === null || raw === undefined) {
        return null;
      }
      return parseSafeDbInteger(raw, columnKey);
    },
  };
}

export interface KeysetCursorPayload {
  timestamp: string;
  id: number;
  mode?: string;
}

export function encodeKeysetCursor(payload: KeysetCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeKeysetCursor(
  cursor: string,
  expectedMode?: string,
): { timestamp: Date; id: number; mode?: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null) {
      throw new AppError('Invalid or malformed pagination cursor', 400, 'INVALID_CURSOR');
    }
    const candidate = parsed as Partial<KeysetCursorPayload>;
    if (
      typeof candidate.timestamp !== 'string' ||
      Number.isNaN(new Date(candidate.timestamp).getTime()) ||
      (expectedMode !== undefined && candidate.mode !== expectedMode)
    ) {
      throw new AppError('Invalid or malformed pagination cursor', 400, 'INVALID_CURSOR');
    }
    const numericId = parseSafeDbInteger(candidate.id, 'cursor.id');
    return {
      timestamp: new Date(candidate.timestamp),
      id: numericId,
      ...(candidate.mode !== undefined ? { mode: candidate.mode } : {}),
    };
  } catch (error) {
    if (error instanceof AppError && error.code === 'INVALID_CURSOR') {
      throw error;
    }
    throw new AppError('Invalid or malformed pagination cursor', 400, 'INVALID_CURSOR');
  }
}
