'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthResponse, AuthUser, UserRole } from '@campuspass/shared';
import { apiPost, getToken, setToken } from './api';

interface AuthContextValue {
  user: AuthUser | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  hasRole: (role: UserRole) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const USER_KEY = 'campuspass_user';

function readStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Hydrate from storage once on the client; the token decides validity server-side.
    const stored = readStoredUser();
    setUser(stored && getToken() ? stored : null);
    setReady(true);
  }, []);

  const persist = useCallback((response: AuthResponse) => {
    setToken(response.accessToken);
    window.localStorage.setItem(USER_KEY, JSON.stringify(response.user));
    setUser(response.user);
    return response.user;
  }, []);

  const login = useCallback(
    async (email: string, password: string) => persist(await apiPost<AuthResponse>('/auth/login', { email, password })),
    [persist],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) =>
      persist(await apiPost<AuthResponse>('/auth/register', { name, email, password })),
    [persist],
  );

  const logout = useCallback(() => {
    setToken(null);
    window.localStorage.removeItem(USER_KEY);
    setUser(null);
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
