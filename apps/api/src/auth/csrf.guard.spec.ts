import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CsrfGuard, SkipCsrf } from './csrf.guard';
import { CSRF_COOKIE, SESSION_COOKIE } from './auth.constants';

const WEB = 'https://campus.example.edu';

class SampleController {
  @SkipCsrf()
  login() {}
  protectedAction() {}
}

function run(method: string, extras: { headers?: Record<string, string>; cookies?: Record<string, string>; handler?: string } = {}) {
  const guard = new CsrfGuard(new Reflector());
  const handler = (SampleController.prototype as any)[extras.handler ?? 'protectedAction'];
  const request = { method, headers: extras.headers ?? {}, cookies: extras.cookies ?? {} };
  const context: any = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => SampleController,
  };
  return () => guard.canActivate(context);
}

describe('CsrfGuard', () => {
  const previous = { WEB_URL: process.env.WEB_URL, CORS_ORIGINS: process.env.CORS_ORIGINS };
  beforeEach(() => {
    process.env.WEB_URL = WEB;
    delete process.env.CORS_ORIGINS;
  });
  afterAll(() => {
    process.env.WEB_URL = previous.WEB_URL;
    process.env.CORS_ORIGINS = previous.CORS_ORIGINS;
  });

  it('never blocks safe methods', () => {
    expect(run('GET', { cookies: { [SESSION_COOKIE]: 'x' }, headers: { origin: 'https://evil.example' } })()).toBe(true);
  });

  it('blocks state-changing requests from a foreign origin, even with a valid bearer token', () => {
    expect(() => run('POST', { headers: { origin: 'https://evil.example', authorization: 'Bearer t' } })()).toThrow(
      ForbiddenException,
    );
  });

  it('allows state-changing requests from the configured web origin', () => {
    expect(run('POST', { headers: { origin: `${WEB}/` } })()).toBe(true);
  });

  it('lets bearer-token (mobile) requests through without a CSRF token', () => {
    expect(run('POST', { headers: { authorization: 'Bearer t' }, cookies: {} })()).toBe(true);
  });

  it('lets anonymous requests through (no cookie session to forge)', () => {
    expect(run('POST')()).toBe(true);
  });

  it('requires the double-submit token for cookie-authenticated writes', () => {
    expect(() => run('POST', { cookies: { [SESSION_COOKIE]: 's' } })()).toThrow(ForbiddenException);
    expect(() =>
      run('DELETE', { cookies: { [SESSION_COOKIE]: 's', [CSRF_COOKIE]: 'abc' }, headers: { 'x-csrf-token': 'xyz' } })(),
    ).toThrow(ForbiddenException);
    expect(() =>
      run('PATCH', { cookies: { [SESSION_COOKIE]: 's', [CSRF_COOKIE]: 'abc' }, headers: { 'x-csrf-token': 'abcd' } })(),
    ).toThrow(ForbiddenException);
  });

  it('accepts a matching double-submit token', () => {
    expect(
      run('PATCH', { cookies: { [SESSION_COOKIE]: 's', [CSRF_COOKIE]: 'a1b2' }, headers: { 'x-csrf-token': 'a1b2' } })(),
    ).toBe(true);
  });

  it('skips the token check only on routes marked @SkipCsrf (still enforcing the origin)', () => {
    expect(run('POST', { cookies: { [SESSION_COOKIE]: 's' }, handler: 'login' })()).toBe(true);
    expect(() =>
      run('POST', { cookies: { [SESSION_COOKIE]: 's' }, handler: 'login', headers: { origin: 'https://evil.example' } })(),
    ).toThrow(ForbiddenException);
  });

  it('rejects the literal "null" origin used by sandboxed or redirected pages', () => {
    expect(() => run('POST', { headers: { origin: 'null' } })()).toThrow(ForbiddenException);
  });
});
