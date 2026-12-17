/** Normalises an origin ("https://Example.com/path" -> "https://example.com"); returns the input unchanged when it is not a URL. */
export function normalizeOrigin(value: string): string {
  try {
    return new URL(value.trim()).origin;
  } catch {
    return value.trim();
  }
}

/** Origins allowed to make credentialed browser requests: WEB_URL plus optional comma-separated CORS_ORIGINS. */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = [env.WEB_URL || 'http://localhost:3000', ...(env.CORS_ORIGINS || '').split(',')];
  return configured
    .map((value) => value.trim())
    .filter(Boolean)
    .map(normalizeOrigin);
}

/** Session cookies are Secure unless COOKIE_SECURE=false is set explicitly (plain-HTTP LAN testing only). */
export function cookiesAreSecure(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.COOKIE_SECURE !== 'false';
}

/**
 * Express `trust proxy` setting. Only enable behind a proxy you control
 * (for example the Next.js rewrite): otherwise clients can spoof X-Forwarded-For
 * and bypass per-IP rate limits.
 */
export function trustProxySetting(env: NodeJS.ProcessEnv = process.env): boolean | number {
  const value = (env.TRUST_PROXY || '').trim().toLowerCase();
  if (!value || value === 'false') return false;
  if (value === 'true') return 1;
  if (/^\d+$/.test(value)) return Number(value);
  return false;
}

/** Global per-IP request budget per minute (login/register have their own, stricter limits). */
export function rateLimitPerMinute(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 120;
}
