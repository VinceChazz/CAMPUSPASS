import { HttpException, HttpStatus } from '@nestjs/common';

export const LOGIN_LOCKOUT_MAX_FAILURES = 10;
export const LOGIN_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;

interface Window {
  failures: number;
  windowStart: number;
}

/**
 * Per-account failed-login limiter. Keyed by the normalised email rather than
 * the client IP, so it still holds when an attacker rotates source addresses or
 * forged X-Forwarded-For values. Only failed attempts count; a success clears the record.
 *
 * In-memory: limits are per API process. A shared store (Redis or a table) is
 * needed when running several API instances.
 */
export class LoginLockout {
  private readonly windows = new Map<string, Window>();

  // Plain constructor parameters (no DI decorator): AuthModule builds this with a factory provider.
  constructor(
    private readonly maxFailures = LOGIN_LOCKOUT_MAX_FAILURES,
    private readonly windowMs = LOGIN_LOCKOUT_WINDOW_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Throws 429 when the account has exhausted its failure budget for the current window. */
  assertNotLocked(key: string): void {
    const window = this.current(key);
    if (window && window.failures >= this.maxFailures) {
      throw new HttpException(
        'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  recordFailure(key: string): void {
    this.prune();
    const window = this.current(key);
    if (window) {
      window.failures += 1;
    } else {
      this.windows.set(key, { failures: 1, windowStart: this.now() });
    }
  }

  reset(key: string): void {
    this.windows.delete(key);
  }

  /** Returns the live window, or undefined (and removes it) once it has expired. */
  private current(key: string): Window | undefined {
    const window = this.windows.get(key);
    if (!window) return undefined;
    if (this.now() - window.windowStart >= this.windowMs) {
      this.windows.delete(key);
      return undefined;
    }
    return window;
  }

  private prune(): void {
    if (this.windows.size < 10_000) return;
    const cutoff = this.now() - this.windowMs;
    for (const [key, window] of this.windows) {
      if (window.windowStart <= cutoff) this.windows.delete(key);
    }
  }
}
