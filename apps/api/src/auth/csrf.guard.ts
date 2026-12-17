import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import { allowedOrigins, normalizeOrigin } from '../config/security-env';
import { CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE } from './auth.constants';

export const SKIP_CSRF_KEY = 'campuspass:skip-csrf';
/** Marks a route that is reached before any session exists (login/register). Origin checks still apply. */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Global CSRF defence for state-changing requests:
 *  1. Any request carrying an Origin header must come from an allowed web origin.
 *  2. Requests authenticated by the session cookie (no Authorization header)
 *     must echo the CSRF cookie in the X-CSRF-Token header (double-submit).
 * Bearer-token requests cannot be forged cross-site by a browser, so they skip (2).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (!UNSAFE_METHODS.has(String(request.method).toUpperCase())) return true;

    const origin = request.headers.origin as string | undefined;
    if (origin !== undefined && !allowedOrigins().includes(normalizeOrigin(origin))) {
      throw new ForbiddenException('Cross-origin request blocked');
    }

    const cookies = (request.cookies ?? {}) as Record<string, string | undefined>;
    const cookieAuthenticated =
      request.headers.authorization === undefined && Boolean(cookies[SESSION_COOKIE] || cookies[CSRF_COOKIE]);
    if (!cookieAuthenticated) return true;

    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const cookieToken = cookies[CSRF_COOKIE];
    const headerToken = request.headers[CSRF_HEADER];
    if (!cookieToken || typeof headerToken !== 'string' || !safeEqual(cookieToken, headerToken)) {
      throw new ForbiddenException('CSRF token missing or invalid');
    }
    return true;
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
