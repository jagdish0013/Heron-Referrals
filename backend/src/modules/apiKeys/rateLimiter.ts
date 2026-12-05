import { Redis } from 'ioredis';

import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface RateLimitConsumeResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochSeconds: number;
  retryAfterSeconds: number;
}

export interface ApiKeyRateLimitStore {
  consume(apiKeyId: number, limit: number, windowMs: number): Promise<RateLimitConsumeResult>;
  close?(): Promise<void>;
}

interface MemoryBucket {
  count: number;
  resetAtMs: number;
}

export class InMemoryApiKeyRateLimitStore implements ApiKeyRateLimitStore {
  private readonly buckets = new Map<string, MemoryBucket>();

  public async consume(
    apiKeyId: number,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitConsumeResult> {
    const now = Date.now();
    const bucketId = Math.floor(now / windowMs);
    const key = `${String(apiKeyId)}:${String(bucketId)}`;
    const resetAtMs = (bucketId + 1) * windowMs;

    const existing = this.buckets.get(key);
    const count = (existing ? existing.count : 0) + 1;
    this.buckets.set(key, { count, resetAtMs });

    return Promise.resolve({
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetEpochSeconds: Math.ceil(resetAtMs / 1000),
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    });
  }
}

class RedisApiKeyRateLimitStore implements ApiKeyRateLimitStore {
  private readonly redis: Redis;

  constructor(redisClient?: Redis) {
    this.redis =
      redisClient ??
      new Redis({
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        password: env.REDIS_PASSWORD || undefined,
        maxRetriesPerRequest: 2,
        enableOfflineQueue: false,
      });
  }

  public async consume(
    apiKeyId: number,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitConsumeResult> {
    const now = Date.now();
    const bucketId = Math.floor(now / windowMs);
    const key = `heron:ratelimit:apikey:${String(apiKeyId)}:${String(bucketId)}`;
    const resetAtMs = (bucketId + 1) * windowMs;

    const count = await this.redis.incr(key);
    if (count === 1) {
      await this.redis.pexpire(key, windowMs + 1000);
    }

    return {
      allowed: count <= limit,
      limit,
      remaining: Math.max(0, limit - count),
      resetEpochSeconds: Math.ceil(resetAtMs / 1000),
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }

  public async close(): Promise<void> {
    await this.redis.quit();
  }
}

let activeStore: ApiKeyRateLimitStore | null = null;
const fallbackStore = new InMemoryApiKeyRateLimitStore();

export function setApiKeyRateLimitStore(store: ApiKeyRateLimitStore | null): void {
  activeStore = store;
}

export async function consumeApiKeyRateLimit(
  apiKeyId: number,
  limit = env.PUBLIC_API_RATE_LIMIT_MAX,
  windowMs = env.PUBLIC_API_RATE_LIMIT_WINDOW_MS,
): Promise<RateLimitConsumeResult> {
  if (!activeStore) {
    if (env.NODE_ENV === 'test') {
      activeStore = fallbackStore;
    } else {
      activeStore = new RedisApiKeyRateLimitStore();
    }
  }

  try {
    return await activeStore.consume(apiKeyId, limit, windowMs);
  } catch (error) {
    logger.warn({ err: error, apiKeyId }, 'Redis API key rate limit fallback triggered');
    return fallbackStore.consume(apiKeyId, limit, windowMs);
  }
}
