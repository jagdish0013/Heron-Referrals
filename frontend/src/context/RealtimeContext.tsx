import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io } from 'socket.io-client';

import { getReferralPresenceRequest } from '../api/referrals';
import type {
  PresenceViewer,
  RealtimePresencePayload,
  RealtimeReferralEventPayload,
} from '../types/realtime';
import { getApiBaseUrl } from '../utils/env';

import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

export interface RealtimeSocketLike {
  connected: boolean;
  on: {
    (event: 'connect' | 'disconnect', listener: () => void): void;
    (event: 'referral:event', listener: (payload: RealtimeReferralEventPayload) => void): void;
    (event: 'presence:updated', listener: (payload: RealtimePresencePayload) => void): void;
    (event: string, listener: (...args: never[]) => void): void;
  };
  off: {
    (event: 'connect' | 'disconnect', listener: () => void): void;
    (event: 'referral:event', listener: (payload: RealtimeReferralEventPayload) => void): void;
    (event: 'presence:updated', listener: (payload: RealtimePresencePayload) => void): void;
    (event: string, listener: (...args: never[]) => void): void;
  };
  emit: (event: string, ...args: unknown[]) => void;
  disconnect: () => void;
}

export type SocketFactory = (token: string) => RealtimeSocketLike;

export interface RealtimeContextValue {
  isConnected: boolean;
  subscribeToReferral: (
    referralId: number,
    onPresenceChange: (viewers: PresenceViewer[]) => void,
  ) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

function formatEventToast(event: RealtimeReferralEventPayload): string {
  const label = event.referenceNumber ?? `#${String(event.referralId)}`;
  switch (event.eventType) {
    case 'referral.created':
      return `New referral ${label} received.`;
    case 'referral.assigned':
      return `Referral ${label} assigned for triage.`;
    case 'referral.reassigned':
      return `Referral ${label} triage reassigned.`;
    case 'referral.triage_decision':
      return `Triage decision recorded for ${label}.`;
    case 'referral.status_changed':
      return `Referral ${label} updated to ${event.state}.`;
    case 'referral.on_hold':
      return `Referral ${label} placed on hold.`;
    case 'referral.rejected':
      return `Referral ${label} was rejected.`;
    case 'referral.booked':
      return `Referral ${label} appointment booked.`;
    case 'referral.rebooked':
      return `Referral ${label} appointment rebooked.`;
    case 'referral.seen':
      return `Referral ${label} marked as Seen.`;
    case 'referral.updated':
    default:
      return `Referral ${label} details updated.`;
  }
}

const defaultSocketFactory: SocketFactory = (token: string): RealtimeSocketLike => {
  const baseUrl = getApiBaseUrl();
  return io(baseUrl || window.location.origin, {
    path: '/api/v1/socket.io',
    auth: { token },
    withCredentials: true,
    transports: ['websocket', 'polling'],
  });
};

interface RealtimeProviderProps {
  children: ReactNode;
  socketFactory?: SocketFactory;
  enableInTests?: boolean;
}

export function RealtimeProvider({
  children,
  socketFactory,
  enableInTests = false,
}: RealtimeProviderProps) {
  const { accessToken, user } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [isConnected, setIsConnected] = useState(false);
  const socketRef = useRef<RealtimeSocketLike | null>(null);
  const seenEventKeysRef = useRef<Map<string, number>>(new Map());
  const presenceListenersRef = useRef<Map<number, Set<(viewers: PresenceViewer[]) => void>>>(
    new Map(),
  );
  const activeRoomsRef = useRef<Set<number>>(new Set());

  const joinRoomOnSocket = useCallback((socket: RealtimeSocketLike, referralId: number) => {
    socket.emit(
      'referral:join',
      referralId,
      (ack?: { ok: boolean; viewers?: PresenceViewer[] }) => {
        if (ack?.ok && Array.isArray(ack.viewers)) {
          const listeners = presenceListenersRef.current.get(referralId);
          if (listeners) {
            for (const listener of listeners) {
              listener(ack.viewers);
            }
          }
        }
      },
    );
  }, []);

  useEffect(() => {
    const isTestEnv = import.meta.env.MODE === 'test';
    if (!accessToken || !user || (isTestEnv && !enableInTests && !socketFactory)) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setIsConnected(false);
      return;
    }

    const factory = socketFactory ?? defaultSocketFactory;
    const socket = factory(accessToken);
    socketRef.current = socket;

    const handleConnect = () => {
      setIsConnected(true);
      for (const referralId of activeRoomsRef.current) {
        joinRoomOnSocket(socket, referralId);
      }
    };

    const handleDisconnect = () => {
      setIsConnected(false);
    };

    const handleReferralEvent = (payload: RealtimeReferralEventPayload) => {
      if (payload.organisationId !== user.organisationId) {
        return;
      }

      const eventKey = `${payload.eventType}:${String(payload.referralId)}:${String(payload.version)}`;
      const now = Date.now();
      const previousSeen = seenEventKeysRef.current.get(eventKey);
      if (previousSeen && now - previousSeen < 5000) {
        return;
      }
      seenEventKeysRef.current.set(eventKey, now);
      if (seenEventKeysRef.current.size > 200) {
        for (const [key, ts] of seenEventKeysRef.current.entries()) {
          if (now - ts > 10000) {
            seenEventKeysRef.current.delete(key);
          }
        }
      }

      void queryClient.invalidateQueries({ queryKey: ['referrals'] });
      void queryClient.invalidateQueries({ queryKey: ['triage-queue'] });
      void queryClient.invalidateQueries({ queryKey: ['referral', payload.referralId] });
      void queryClient.invalidateQueries({ queryKey: ['triage', payload.referralId] });
      void queryClient.invalidateQueries({ queryKey: ['referral-bookings', payload.referralId] });
      void queryClient.invalidateQueries({ queryKey: ['referral-history', payload.referralId] });
      if (user.role === 'ADMIN' || user.role === 'CLINICIAN') {
        void queryClient.invalidateQueries({ queryKey: ['triage-notes', payload.referralId] });
      }

      if (payload.actorUserId !== user.id) {
        pushToast(formatEventToast(payload), 'info');
      }
    };

    const handlePresenceUpdated = (payload: RealtimePresencePayload) => {
      const listeners = presenceListenersRef.current.get(payload.referralId);
      if (listeners) {
        for (const listener of listeners) {
          listener(payload.viewers);
        }
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('referral:event', handleReferralEvent);
    socket.on('presence:updated', handlePresenceUpdated);

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('referral:event', handleReferralEvent);
      socket.off('presence:updated', handlePresenceUpdated);
      socket.disconnect();
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      setIsConnected(false);
    };
  }, [accessToken, enableInTests, joinRoomOnSocket, pushToast, queryClient, socketFactory, user]);

  const subscribeToReferral = useCallback(
    (referralId: number, onPresenceChange: (viewers: PresenceViewer[]) => void) => {
      const existingListeners = presenceListenersRef.current.get(referralId) ?? new Set();
      existingListeners.add(onPresenceChange);
      presenceListenersRef.current.set(referralId, existingListeners);
      activeRoomsRef.current.add(referralId);

      const socket = socketRef.current;
      if (socket && socket.connected) {
        joinRoomOnSocket(socket, referralId);
      }

      const heartbeatInterval = setInterval(() => {
        const currentSocket = socketRef.current;
        if (currentSocket && currentSocket.connected) {
          currentSocket.emit('referral:heartbeat', referralId);
        }
      }, 15_000);

      return () => {
        clearInterval(heartbeatInterval);
        const listeners = presenceListenersRef.current.get(referralId);
        if (listeners) {
          listeners.delete(onPresenceChange);
          if (listeners.size === 0) {
            presenceListenersRef.current.delete(referralId);
            activeRoomsRef.current.delete(referralId);
            const currentSocket = socketRef.current;
            if (currentSocket && currentSocket.connected) {
              currentSocket.emit('referral:leave', referralId);
            }
          }
        }
      };
    },
    [joinRoomOnSocket],
  );

  const value = useMemo<RealtimeContextValue>(
    () => ({ isConnected, subscribeToReferral }),
    [isConnected, subscribeToReferral],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    return {
      isConnected: false,
      subscribeToReferral: () => () => undefined,
    };
  }
  return ctx;
}

export function useReferralPresence(referralId: number | undefined): PresenceViewer[] {
  const { subscribeToReferral } = useRealtime();
  const [viewers, setViewers] = useState<PresenceViewer[]>([]);

  useEffect(() => {
    if (!referralId) {
      setViewers([]);
      return;
    }

    let cancelled = false;
    void getReferralPresenceRequest(referralId)
      .then((initialViewers) => {
        if (!cancelled) {
          setViewers(initialViewers);
        }
      })
      .catch(() => undefined);

    const unsubscribe = subscribeToReferral(referralId, (nextViewers) => {
      if (!cancelled) {
        setViewers(nextViewers);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [referralId, subscribeToReferral]);

  return viewers;
}
