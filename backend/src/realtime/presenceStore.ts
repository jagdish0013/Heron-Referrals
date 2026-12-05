import type { Redis } from 'ioredis';

import type { UserRole } from '../common/permissions.js';

import type { PresenceViewer } from './realtime.types.js';

const PRESENCE_TTL_MS = 45_000;

export interface PresenceSessionInput {
  organisationId: number;
  referralId: number;
  socketId: string;
  userId: number;
  fullName: string;
  role: UserRole;
}

interface StoredPresenceEntry extends PresenceViewer {
  socketId: string;
  expiresAtMs: number;
}

export interface PresenceStore {
  join(input: PresenceSessionInput): Promise<PresenceViewer[]>;
  heartbeat(organisationId: number, referralId: number, socketId: string): Promise<void>;
  leave(organisationId: number, referralId: number, socketId: string): Promise<PresenceViewer[]>;
  listViewers(organisationId: number, referralId: number): Promise<PresenceViewer[]>;
  close(): Promise<void>;
}

function deduplicateViewers(entries: StoredPresenceEntry[], nowMs: number): PresenceViewer[] {
  const byUser = new Map<number, PresenceViewer>();
  for (const entry of entries) {
    if (entry.expiresAtMs <= nowMs) {
      continue;
    }
    const existing = byUser.get(entry.userId);
    if (!existing || entry.joinedAt < existing.joinedAt) {
      byUser.set(entry.userId, {
        userId: entry.userId,
        fullName: entry.fullName,
        role: entry.role,
        joinedAt: entry.joinedAt,
      });
    }
  }
  return Array.from(byUser.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export class InMemoryPresenceStore implements PresenceStore {
  private readonly rooms = new Map<string, Map<string, StoredPresenceEntry>>();

  private roomKey(organisationId: number, referralId: number): string {
    return `${String(organisationId)}:${String(referralId)}`;
  }

  public join(input: PresenceSessionInput): Promise<PresenceViewer[]> {
    const nowMs = Date.now();
    const key = this.roomKey(input.organisationId, input.referralId);
    const room = this.rooms.get(key) ?? new Map<string, StoredPresenceEntry>();
    this.rooms.set(key, room);

    const existing = room.get(input.socketId);
    room.set(input.socketId, {
      socketId: input.socketId,
      userId: input.userId,
      fullName: input.fullName,
      role: input.role,
      joinedAt: existing?.joinedAt ?? new Date(nowMs).toISOString(),
      expiresAtMs: nowMs + PRESENCE_TTL_MS,
    });

    return Promise.resolve(this.pruneAndList(key, nowMs));
  }

  public heartbeat(organisationId: number, referralId: number, socketId: string): Promise<void> {
    const nowMs = Date.now();
    const key = this.roomKey(organisationId, referralId);
    const room = this.rooms.get(key);
    const entry = room?.get(socketId);
    if (entry) {
      entry.expiresAtMs = nowMs + PRESENCE_TTL_MS;
    }
    return Promise.resolve();
  }

  public leave(
    organisationId: number,
    referralId: number,
    socketId: string,
  ): Promise<PresenceViewer[]> {
    const key = this.roomKey(organisationId, referralId);
    const room = this.rooms.get(key);
    if (room) {
      room.delete(socketId);
      if (room.size === 0) {
        this.rooms.delete(key);
      }
    }
    return Promise.resolve(this.pruneAndList(key, Date.now()));
  }

  public listViewers(organisationId: number, referralId: number): Promise<PresenceViewer[]> {
    return Promise.resolve(this.pruneAndList(this.roomKey(organisationId, referralId), Date.now()));
  }

  private pruneAndList(key: string, nowMs: number): PresenceViewer[] {
    const room = this.rooms.get(key);
    if (!room) {
      return [];
    }
    for (const [socketId, entry] of room.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        room.delete(socketId);
      }
    }
    if (room.size === 0) {
      this.rooms.delete(key);
      return [];
    }
    return deduplicateViewers(Array.from(room.values()), nowMs);
  }

  public close(): Promise<void> {
    this.rooms.clear();
    return Promise.resolve();
  }
}

export class RedisPresenceStore implements PresenceStore {
  private readonly redis: Redis;
  private readonly ownsClient: boolean;

  constructor(redis: Redis, ownsClient = false) {
    this.redis = redis;
    this.ownsClient = ownsClient;
  }

  private zsetKey(organisationId: number, referralId: number): string {
    return `heron:presence:z:${String(organisationId)}:${String(referralId)}`;
  }

  private metaKey(organisationId: number, referralId: number): string {
    return `heron:presence:m:${String(organisationId)}:${String(referralId)}`;
  }

  public async join(input: PresenceSessionInput): Promise<PresenceViewer[]> {
    const nowMs = Date.now();
    const zKey = this.zsetKey(input.organisationId, input.referralId);
    const mKey = this.metaKey(input.organisationId, input.referralId);
    const existingRaw = await this.redis.hget(mKey, input.socketId);
    let joinedAt = new Date(nowMs).toISOString();
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw) as StoredPresenceEntry;
        joinedAt = parsed.joinedAt;
      } catch {
        joinedAt = new Date(nowMs).toISOString();
      }
    }

    const entry: StoredPresenceEntry = {
      socketId: input.socketId,
      userId: input.userId,
      fullName: input.fullName,
      role: input.role,
      joinedAt,
      expiresAtMs: nowMs + PRESENCE_TTL_MS,
    };

    const ttlSeconds = Math.ceil((PRESENCE_TTL_MS + 15_000) / 1000);
    await this.redis
      .multi()
      .zadd(zKey, entry.expiresAtMs, input.socketId)
      .hset(mKey, input.socketId, JSON.stringify(entry))
      .expire(zKey, ttlSeconds)
      .expire(mKey, ttlSeconds)
      .exec();

    return this.listViewers(input.organisationId, input.referralId);
  }

  public async heartbeat(
    organisationId: number,
    referralId: number,
    socketId: string,
  ): Promise<void> {
    const nowMs = Date.now();
    const zKey = this.zsetKey(organisationId, referralId);
    const mKey = this.metaKey(organisationId, referralId);
    const existingRaw = await this.redis.hget(mKey, socketId);
    if (!existingRaw) {
      return;
    }

    const parsed = JSON.parse(existingRaw) as StoredPresenceEntry;
    parsed.expiresAtMs = nowMs + PRESENCE_TTL_MS;
    const ttlSeconds = Math.ceil((PRESENCE_TTL_MS + 15_000) / 1000);

    await this.redis
      .multi()
      .zadd(zKey, parsed.expiresAtMs, socketId)
      .hset(mKey, socketId, JSON.stringify(parsed))
      .expire(zKey, ttlSeconds)
      .expire(mKey, ttlSeconds)
      .exec();
  }

  public async leave(
    organisationId: number,
    referralId: number,
    socketId: string,
  ): Promise<PresenceViewer[]> {
    const zKey = this.zsetKey(organisationId, referralId);
    const mKey = this.metaKey(organisationId, referralId);
    await this.redis.multi().zrem(zKey, socketId).hdel(mKey, socketId).exec();
    return this.listViewers(organisationId, referralId);
  }

  public async listViewers(organisationId: number, referralId: number): Promise<PresenceViewer[]> {
    const nowMs = Date.now();
    const zKey = this.zsetKey(organisationId, referralId);
    const mKey = this.metaKey(organisationId, referralId);

    const expiredSocketIds = await this.redis.zrangebyscore(zKey, '-inf', nowMs);
    if (expiredSocketIds.length > 0) {
      await this.redis
        .multi()
        .zremrangebyscore(zKey, '-inf', nowMs)
        .hdel(mKey, ...expiredSocketIds)
        .exec();
    }

    const activeSocketIds = await this.redis.zrangebyscore(zKey, nowMs + 1, '+inf');
    if (activeSocketIds.length === 0) {
      return [];
    }

    const rawValues = await this.redis.hmget(mKey, ...activeSocketIds);
    const entries: StoredPresenceEntry[] = [];
    for (const raw of rawValues) {
      if (!raw) {
        continue;
      }
      try {
        entries.push(JSON.parse(raw) as StoredPresenceEntry);
      } catch {
        // Ignore malformed entry
      }
    }

    return deduplicateViewers(entries, nowMs);
  }

  public async close(): Promise<void> {
    if (this.ownsClient) {
      await this.redis.quit();
    }
  }
}

let activePresenceStore: PresenceStore = new InMemoryPresenceStore();

export function setActivePresenceStore(store: PresenceStore): void {
  activePresenceStore = store;
}

export function getActivePresenceStore(): PresenceStore {
  return activePresenceStore;
}
