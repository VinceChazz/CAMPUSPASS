import type { ApiError } from '@campuspass/shared';

const TOKEN_KEY = 'campuspass_token';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly payload: ApiError | null;

  constructor(message: string, status: number, payload: ApiError | null) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.payload = payload;
  }
}

function messageFrom(payload: ApiError | null, status: number): string {
  if (payload?.message) {
    return Array.isArray(payload.message) ? payload.message.join(' · ') : payload.message;
  }
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'The requested resource was not found.';
  if (status === 413) return 'That file is too large to upload.';
  return `Request failed (${status})`;
}

/**
 * Fetch wrapper for the CampusPass API. Relative `/api/...` paths are proxied
 * to the backend by next.config.mjs rewrites, so this works in development,
 * production and behind proxies alike.
 */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, headers });
  } catch {
    throw new ApiRequestError('Cannot reach the CampusPass API. Is the backend running?', 0, null);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: ApiError | null = null;
  if (text) {
    try {
      payload = JSON.parse(text) as ApiError;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && token) setToken(null);
    throw new ApiRequestError(messageFrom(payload, response.status), response.status, payload);
  }
  return payload as T;
}

export const apiGet = <T>(path: string) => api<T>(path);
export const apiPost = <T>(path: string, body?: unknown) =>
  api<T>(path, {
    method: 'POST',
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
export const apiPatch = <T>(path: string, body?: unknown) =>
  api<T>(path, {
    method: 'PATCH',
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
export const apiDelete = <T>(path: string) => api<T>(path, { method: 'DELETE' });
