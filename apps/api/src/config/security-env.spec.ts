import { allowedOrigins, cookiesAreSecure, normalizeOrigin, rateLimitPerMinute, trustProxySetting } from './security-env';

describe('security environment parsing', () => {
  it('allows the configured web origin plus CORS_ORIGINS, normalised', () => {
    expect(
      allowedOrigins({
        WEB_URL: 'https://Campus.example.edu/',
        CORS_ORIGINS: ' http://localhost:3000 , https://preview.example.dev/path ',
      } as NodeJS.ProcessEnv),
    ).toEqual(['https://campus.example.edu', 'http://localhost:3000', 'https://preview.example.dev']);
  });

  it('defaults the web origin to localhost:3000', () => {
    expect(allowedOrigins({} as NodeJS.ProcessEnv)).toEqual(['http://localhost:3000']);
  });

  it('normalizeOrigin leaves non-URL strings unchanged', () => {
    expect(normalizeOrigin('null')).toBe('null');
  });

  it('keeps cookies Secure unless COOKIE_SECURE=false is explicit', () => {
    expect(cookiesAreSecure({} as NodeJS.ProcessEnv)).toBe(true);
    expect(cookiesAreSecure({ COOKIE_SECURE: 'true' } as NodeJS.ProcessEnv)).toBe(true);
    expect(cookiesAreSecure({ COOKIE_SECURE: 'false' } as NodeJS.ProcessEnv)).toBe(false);
  });

  it('trusts no proxy by default, and only the listed TRUSTED_PROXIES entries otherwise', () => {
    expect(trustProxySetting({} as NodeJS.ProcessEnv)).toBe(false);
    const trust = trustProxySetting({ TRUSTED_PROXIES: '127.0.0.1, 10.0.0.0/8' } as NodeJS.ProcessEnv);
    expect(typeof trust).toBe('function');
    expect((trust as (a: string) => boolean)('127.0.0.1')).toBe(true);
    expect((trust as (a: string) => boolean)('10.4.5.6')).toBe(true);
    expect((trust as (a: string) => boolean)('203.0.113.9')).toBe(false);
  });

  it('refuses the legacy TRUST_PROXY flag instead of silently ignoring it', () => {
    expect(() => trustProxySetting({ TRUST_PROXY: '1' } as NodeJS.ProcessEnv)).toThrow(/replaced by TRUSTED_PROXIES/);
  });


  it('falls back to 120 requests per minute for invalid rate limits', () => {
    expect(rateLimitPerMinute({} as NodeJS.ProcessEnv)).toBe(120);
    expect(rateLimitPerMinute({ RATE_LIMIT_PER_MINUTE: '-5' } as NodeJS.ProcessEnv)).toBe(120);
    expect(rateLimitPerMinute({ RATE_LIMIT_PER_MINUTE: '300' } as NodeJS.ProcessEnv)).toBe(300);
  });
});
