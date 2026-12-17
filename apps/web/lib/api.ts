import type { ApiError } from '@campuspass/shared';

/**
 * Session handling: the API issues an httpOnly session cookie, so JavaScript
 * never sees the bearer token. Writes carry the double-submit CSRF token from
 * the readable `cp_csrf` cookie in the X-CSRF-Token header.
 */
export const CSRF_COOKIE = 'cp_csrf';
export const SESSION_EXPIRED_EVENT = 'campuspass:session-expired';
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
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
  if (status === 429) return 'Too many attempts. Please wait a few minutes and try again.';
  return `Request failed (${status})`;
}

/**
 * Fetch wrapper for the CampusPass API. Relative `/api/...` paths are proxied
 * to the backend by next.config.mjs rewrites, so the browser stays same-origin
 * and the session cookie is sent automatically.
 */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const method = (options.method ?? 'GET').toUpperCase();
  if (UNSAFE_METHODS.has(method)) {
    const csrf = readCookie(CSRF_COOKIE);
    if (csrf) headers.set('X-CSRF-Token', csrf);
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, method, headers, credentials: 'same-origin' });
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
    // An expired or revoked session on a protected call: let the auth provider drop the user.
    if (response.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined') {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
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
