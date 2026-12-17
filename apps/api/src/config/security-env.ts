import { isTrustedProxy, parseTrustedProxies } from './trusted-proxies';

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
 * Express `trust proxy` value built from TRUSTED_PROXIES. Forwarding headers are read
 * only when the socket peer is on the list; with no list, the socket address is used.
 * The legacy TRUST_PROXY flag is rejected rather than silently ignored.
 */
export function trustProxySetting(env: NodeJS.ProcessEnv = process.env): false | ((address: string) => boolean) {
  if ((env.TRUST_PROXY || '').trim()) {
    throw new Error(
      'TRUST_PROXY has been replaced by TRUSTED_PROXIES (a list of proxy IP addresses or CIDR ranges). Remove TRUST_PROXY.',
    );
  }
  const entries = parseTrustedProxies(env.TRUSTED_PROXIES);
  if (!entries.length) return false;
  return (address: string) => isTrustedProxy(address, entries);
}

/** Global per-IP request budget per minute (login/register have their own, stricter limits). */
export function rateLimitPerMinute(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.RATE_LIMIT_PER_MINUTE);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 120;
}
