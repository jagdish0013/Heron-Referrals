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

import { loginRequest, logoutRequest, refreshSessionRequest } from '../api/auth';
import { configureApiAuthHandlers } from '../api/client';
import type { AuthUser, LoginPayload, Permission, UserRole } from '../types/auth';

export interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  isInitializing: boolean;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<AuthUser>;
  logout: () => Promise<void>;
  updateUserState: (nextUser: AuthUser) => void;
  hasRole: (...roles: UserRole[]) => boolean;
  hasPermission: (permission: Permission) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
  skipInitialRefresh?: boolean;
}

export function AuthProvider({ children, skipInitialRefresh = false }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(!skipInitialRefresh);

  const tokenRef = useRef<string | null>(accessToken);
  tokenRef.current = accessToken;

  const clearSession = useCallback(() => {
    tokenRef.current = null;
    setAccessToken(null);
    setUser(null);
  }, []);

  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    try {
      const session = await refreshSessionRequest();
      tokenRef.current = session.accessToken;
      setAccessToken(session.accessToken);
      setUser(session.user);
      return session.accessToken;
    } catch {
      clearSession();
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    configureApiAuthHandlers({
      getAccessToken: () => tokenRef.current,
      refreshAccessToken,
      onSessionExpired: clearSession,
    });

    return () => {
      configureApiAuthHandlers(null);
    };
  }, [clearSession, refreshAccessToken]);

  useEffect(() => {
    if (skipInitialRefresh) {
      return;
    }

    let cancelled = false;
    void refreshSessionRequest()
      .then((session) => {
        if (!cancelled) {
          tokenRef.current = session.accessToken;
          setAccessToken(session.accessToken);
          setUser(session.user);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearSession();
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsInitializing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clearSession, skipInitialRefresh]);

  const login = useCallback(async (payload: LoginPayload): Promise<AuthUser> => {
    const session = await loginRequest(payload);
    tokenRef.current = session.accessToken;
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await logoutRequest();
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const updateUserState = useCallback((nextUser: AuthUser) => {
    setUser(nextUser);
  }, []);

  const hasRole = useCallback(
    (...roles: UserRole[]): boolean => {
      return user !== null && roles.includes(user.role);
    },
    [user],
  );

  const hasPermission = useCallback(
    (permission: Permission): boolean => {
      return user !== null && user.permissions.includes(permission);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      isInitializing,
      isAuthenticated: user !== null && accessToken !== null,
      login,
      logout,
      updateUserState,
      hasRole,
      hasPermission,
    }),
    [accessToken, hasPermission, hasRole, isInitializing, login, logout, updateUserState, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
