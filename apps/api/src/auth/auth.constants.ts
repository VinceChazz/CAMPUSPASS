import type { CookieOptions } from 'express';
import { cookiesAreSecure } from '../config/security-env';

export const SESSION_TTL_SECONDS = 12 * 60 * 60;
export const SESSION_COOKIE = 'cp_session';
/** Readable by the web client (double-submit CSRF token). Not a credential on its own. */
export const CSRF_COOKIE = 'cp_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: cookiesAreSecure(),
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_TTL_SECONDS * 1000,
  };
}

export function csrfCookieOptions(): CookieOptions {
  return { ...sessionCookieOptions(), httpOnly: false };
}
