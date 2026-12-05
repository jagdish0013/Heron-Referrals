import { Redis } from 'ioredis';

import { env } from '../config/env.js';
import { sequelize } from '../database/index.js';

export interface DependencyCheckResult {
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

export interface ReadinessDependencies {
  checkDatabase: () => Promise<DependencyCheckResult>;
  checkRedis: () => Promise<DependencyCheckResult>;
  checkMinio: () => Promise<DependencyCheckResult>;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export async function checkDatabaseHealth(): Promise<DependencyCheckResult> {
  const startedAt = performance.now();
  try {
    await sequelize.authenticate();
    return {
      status: 'up',
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Math.round(performance.now() - startedAt),
      error: getErrorMessage(error),
    };
  }
}

export async function checkRedisHealth(): Promise<DependencyCheckResult> {
  const startedAt = performance.now();
  const client = new Redis({
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    lazyConnect: true,
    connectTimeout: env.HEALTH_CHECK_TIMEOUT_MS,
    commandTimeout: env.HEALTH_CHECK_TIMEOUT_MS,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });

  client.on('error', () => {});

  try {
    await client.connect();
    await client.ping();
    return {
      status: 'up',
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Math.round(performance.now() - startedAt),
      error: getErrorMessage(error),
    };
  } finally {
    client.disconnect();
  }
}

export async function checkMinioHealth(): Promise<DependencyCheckResult> {
  const startedAt = performance.now();
  const minioHealthUrl = new URL('/minio/health/live', env.MINIO_ENDPOINT).toString();
  try {
    const response = await fetch(minioHealthUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(env.HEALTH_CHECK_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`MinIO returned status ${String(response.status)}`);
    }
    return {
      status: 'up',
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch (error) {
    return {
      status: 'down',
      latencyMs: Math.round(performance.now() - startedAt),
      error: getErrorMessage(error),
    };
  }
}

export const defaultReadinessDependencies: ReadinessDependencies = {
  checkDatabase: checkDatabaseHealth,
  checkRedis: checkRedisHealth,
  checkMinio: checkMinioHealth,
};
