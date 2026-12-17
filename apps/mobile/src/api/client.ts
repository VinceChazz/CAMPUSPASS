import { tokenStore } from '../auth/tokenStore';

/**
 * API client for the native app. Uses `/auth/mobile/*`, which returns a bearer
 * token, and sends it as `Authorization: Bearer` (no cookies, no CSRF header).
 * Set EXPO_PUBLIC_API_URL to a host the device can reach (not localhost on a phone).
 */
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface MobileUser {
  id: string;
  email: string;
  name?: string;
  roles: string[];
}

export class MobileApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'MobileApiError';
  }
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await tokenStore.get();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  const payload = text ? safeJson(text) : null;
  if (!response.ok) {
    const message = Array.isArray(payload?.message) ? payload.message.join(' · ') : payload?.message;
    if (response.status === 401) await tokenStore.clear();
    throw new MobileApiError(message ?? `Request failed (${response.status})`, response.status);
  }
  return payload as T;
}

function safeJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function mobileLogin(email: string, password: string): Promise<MobileUser> {
  const session = await request<{ accessToken: string; user: MobileUser }>('/auth/mobile/login', {
    method: 'POST',
    body: { email, password },
  });
  await tokenStore.set(session.accessToken);
  return session.user;
}

export async function mobileRegister(name: string, email: string, password: string): Promise<MobileUser> {
  const session = await request<{ accessToken: string; user: MobileUser }>('/auth/mobile/register', {
    method: 'POST',
    body: { name, email, password },
  });
  await tokenStore.set(session.accessToken);
  return session.user;
}

export async function mobileCurrentUser(): Promise<MobileUser> {
  const response = await request<{ user: MobileUser }>('/auth/me');
  return response.user;
}

/** Forgets the device token. Use logoutEverywhere to also revoke it on the server. */
export async function mobileLogout(): Promise<void> {
  await tokenStore.clear();
}

export async function mobileLogoutEverywhere(): Promise<void> {
  try {
    await request<void>('/auth/logout-all', { method: 'POST' });
  } finally {
    await tokenStore.clear();
  }
}

export const mobileRequest = request;
