'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthResponse, AuthUser, UserRole } from '@campuspass/shared';
import { SESSION_EXPIRED_EVENT, apiGet, apiPost } from './api';

interface AuthContextValue {
  user: AuthUser | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  hasRole: (role: UserRole) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The session lives in an httpOnly cookie managed by the API. The browser only
 * knows the signed-in user as returned by GET /api/auth/me, which is re-read on
 * every page load, so role changes and revoked sessions are reflected at once.
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    apiGet<{ user: AuthUser }>('/auth/me')
      .then((response) => active && setUser(response.user))
      .catch(() => active && setUser(null))
      .finally(() => active && setReady(true));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const expire = () => setUser(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, expire);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expire);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const response = await apiPost<AuthResponse>('/auth/login', { email, password });
    setUser(response.user);
    return response.user;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const response = await apiPost<AuthResponse>('/auth/register', { name, email, password });
    setUser(response.user);
    return response.user;
  }, []);

  const logout = useCallback(async () => {
    // Clear local state first so the UI reacts immediately; the server call clears the cookies.
    setUser(null);
    try {
      await apiPost('/auth/logout');
    } catch {
      // Cookies may already be gone; the local state is cleared regardless.
    }
  }, []);

  const hasRole = useCallback((role: UserRole) => Boolean(user?.roles?.includes(role)), [user]);

  const value = useMemo(
    () => ({ user, ready, login, register, logout, hasRole }),
    [user, ready, login, register, logout, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
