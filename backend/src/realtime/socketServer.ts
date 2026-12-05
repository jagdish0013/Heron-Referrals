import type { Server as HttpServer } from 'node:http';

import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { Server, type Socket } from 'socket.io';

import { positiveIntIdSchema } from '../common/identifiers.js';
import type { UserRole } from '../common/permissions.js';
import { env } from '../config/env.js';
import { Organisation, Referral, User } from '../database/models.js';
import { assertClinicianReferralEligibility } from '../modules/referrals/referral.service.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { logger } from '../utils/logger.js';

import {
  getActivePresenceStore,
  InMemoryPresenceStore,
  RedisPresenceStore,
  setActivePresenceStore,
  type PresenceStore,
} from './presenceStore.js';
import type {
  ClientToServerEvents,
  RealtimeReferralEventPayload,
  ServerToClientEvents,
  SocketJoinAck,
} from './realtime.types.js';
import {
  getOrgDashboardRoom,
  getOrgReferralRoom,
  getOrgUserRoom,
  setRealtimeBroadcaster,
} from './realtimeEmitter.js';

const referralIdSchema = positiveIntIdSchema('referral ID');

interface SocketAuthContext {
  userId: number;
  organisationId: number;
  role: UserRole;
  fullName: string;
}

interface SocketData {
  auth: SocketAuthContext;
  joinedReferrals: Set<number>;
}

export type TypedSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export interface CreateSocketServerOptions {
  enableRedis?: boolean;
  presenceStore?: PresenceStore;
  path?: string;
}

export interface RealtimeServerHandle {
  io: TypedSocketServer;
  presenceStore: PresenceStore;
  close: () => Promise<void>;
}

function extractBearerToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth.token as unknown;
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }

  const headerAuth = socket.handshake.headers.authorization;
  if (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')) {
    return headerAuth.slice(7).trim();
  }

  return null;
}

async function authenticateSocketConnection(socket: TypedSocket): Promise<SocketAuthContext> {
  const token = extractBearerToken(socket);
  if (!token) {
    throw new Error('Authentication token missing');
  }

  const claims = verifyAccessToken(token);
  const user = await User.findOne({
    where: {
      id: claims.sub,
      organisationId: claims.orgId,
    },
    include: [{ model: Organisation, as: 'organisation', required: true }],
  });

  if (!user || !user.isActive || !user.organisation || !user.organisation.isActive) {
    throw new Error('Inactive or unknown user/organisation');
  }

  return {
    userId: user.id,
    organisationId: user.organisationId,
    role: user.role,
    fullName: `${user.firstName} ${user.lastName}`.trim(),
  };
}

export async function createSocketServer(
  httpServer: HttpServer,
  options: CreateSocketServerOptions = {},
): Promise<RealtimeServerHandle> {
  const io: TypedSocketServer = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
  >(httpServer, {
    path: options.path ?? '/api/v1/socket.io',
    cors: {
      origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  let pubClient: Redis | null = null;
  let subClient: Redis | null = null;
  let relaySubClient: Redis | null = null;
  let presenceStore: PresenceStore = options.presenceStore ?? new InMemoryPresenceStore();

  const shouldUseRedis = options.enableRedis ?? env.NODE_ENV !== 'test';
  if (shouldUseRedis) {
    try {
      const redisOptions = {
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
        password: env.REDIS_PASSWORD || undefined,
        lazyConnect: true,
        maxRetriesPerRequest: 3,
      };
      pubClient = new Redis(redisOptions);
      subClient = pubClient.duplicate();
      relaySubClient = pubClient.duplicate();
      await Promise.all([pubClient.connect(), subClient.connect(), relaySubClient.connect()]);
      io.adapter(createAdapter(pubClient, subClient));
      await relaySubClient.subscribe('heron:realtime:relay');
      relaySubClient.on('message', (_channel, message) => {
        try {
          const parsed = JSON.parse(message) as {
            rooms: string[];
            payload: RealtimeReferralEventPayload;
          };
          if (Array.isArray(parsed.rooms) && parsed.rooms.length > 0) {
            io.to(parsed.rooms).emit('referral:event', parsed.payload);
          }
        } catch {
          // Ignore malformed relay payload
        }
      });
      if (!options.presenceStore) {
        presenceStore = new RedisPresenceStore(pubClient, false);
      }
      logger.info(
        { instance: env.INSTANCE_ID, redisHost: env.REDIS_HOST },
        'Socket.IO Redis adapter and presence store connected',
      );
    } catch (error) {
      logger.warn(
        { err: error },
        'Unable to attach Socket.IO Redis adapter; falling back to in-memory adapter',
      );
      if (relaySubClient) {
        await relaySubClient.quit().catch(() => undefined);
        relaySubClient = null;
      }
      if (pubClient) {
        await pubClient.quit().catch(() => undefined);
        pubClient = null;
      }
      if (subClient) {
        await subClient.quit().catch(() => undefined);
        subClient = null;
      }
    }
  }

  setActivePresenceStore(presenceStore);

  setRealtimeBroadcaster((rooms: string[], payload: RealtimeReferralEventPayload) => {
    if (rooms.length === 0) {
      return;
    }
    io.to(rooms).emit('referral:event', payload);
  });

  io.use((socket, next) => {
    void authenticateSocketConnection(socket)
      .then((authContext) => {
        socket.data.auth = authContext;
        socket.data.joinedReferrals = new Set<number>();
        next();
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Unauthorized';
        next(new Error(message));
      });
  });

  io.on('connection', (socket) => {
    const { auth, joinedReferrals } = socket.data;

    if (auth.role === 'ADMIN' || auth.role === 'COORDINATOR') {
      void socket.join(getOrgDashboardRoom(auth.organisationId));
    }
    void socket.join(getOrgUserRoom(auth.organisationId, auth.userId));

    socket.on('referral:join', (referralId, ack) => {
      const reply = (response: SocketJoinAck): void => {
        if (ack) {
          ack(response);
        }
      };

      const parsedId = referralIdSchema.safeParse(referralId);
      if (!parsedId.success) {
        reply({ ok: false, error: 'Invalid referral ID format' });
        return;
      }

      void (async () => {
        const referral = await Referral.findOne({
          where: { id: parsedId.data, organisationId: auth.organisationId },
          attributes: ['id'],
        });
        if (!referral) {
          reply({ ok: false, error: 'Referral not found in your organisation' });
          return;
        }

        await assertClinicianReferralEligibility(
          auth.organisationId,
          parsedId.data,
          auth.userId,
          auth.role,
        );

        const room = getOrgReferralRoom(auth.organisationId, parsedId.data);
        await socket.join(room);
        joinedReferrals.add(parsedId.data);

        const viewers = await presenceStore.join({
          organisationId: auth.organisationId,
          referralId: parsedId.data,
          socketId: socket.id,
          userId: auth.userId,
          fullName: auth.fullName,
          role: auth.role,
        });

        io.to(room).emit('presence:updated', {
          referralId: parsedId.data,
          viewers,
        });

        reply({ ok: true, viewers });
      })().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Access denied';
        reply({ ok: false, error: message });
      });
    });

    socket.on('referral:heartbeat', (referralId) => {
      const parsed = referralIdSchema.safeParse(referralId);
      if (!parsed.success || !joinedReferrals.has(parsed.data)) {
        return;
      }
      void presenceStore
        .heartbeat(auth.organisationId, parsed.data, socket.id)
        .catch((error: unknown) => {
          logger.warn(
            { err: error, referralId: parsed.data },
            'Failed to refresh referral presence heartbeat',
          );
        });
    });

    const handleLeaveReferral = async (referralId: number): Promise<void> => {
      if (!joinedReferrals.delete(referralId)) {
        return;
      }
      const room = getOrgReferralRoom(auth.organisationId, referralId);
      await socket.leave(room);
      const viewers = await presenceStore.leave(auth.organisationId, referralId, socket.id);
      io.to(room).emit('presence:updated', { referralId, viewers });
    };

    socket.on('referral:leave', (referralId, ack) => {
      const parsed = referralIdSchema.safeParse(referralId);
      if (!parsed.success) {
        if (ack) {
          ack();
        }
        return;
      }
      void handleLeaveReferral(parsed.data)
        .catch((error: unknown) => {
          logger.warn(
            { err: error, referralId: parsed.data },
            'Failed to remove referral presence on leave',
          );
        })
        .finally(() => {
          if (ack) {
            ack();
          }
        });
    });

    socket.on('disconnect', () => {
      const activeIds = Array.from(joinedReferrals);
      if (activeIds.length === 0) {
        return;
      }
      void Promise.all(
        activeIds.map(async (referralId) => {
          joinedReferrals.delete(referralId);
          const room = getOrgReferralRoom(auth.organisationId, referralId);
          const viewers = await presenceStore.leave(auth.organisationId, referralId, socket.id);
          io.to(room).emit('presence:updated', { referralId, viewers });
        }),
      ).catch((error: unknown) => {
        logger.warn({ err: error }, 'Error cleaning up socket presence on disconnect');
      });
    });
  });

  const close = async (): Promise<void> => {
    setRealtimeBroadcaster(null);
    if (getActivePresenceStore() === presenceStore) {
      setActivePresenceStore(new InMemoryPresenceStore());
    }
    await io.close();
    await presenceStore.close().catch(() => undefined);
    if (relaySubClient) {
      await relaySubClient.quit().catch(() => undefined);
    }
    if (subClient) {
      await subClient.quit().catch(() => undefined);
    }
    if (pubClient) {
      await pubClient.quit().catch(() => undefined);
    }
  };

  return {
    io,
    presenceStore,
    close,
  };
}
