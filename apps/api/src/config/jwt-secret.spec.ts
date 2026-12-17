import { resolveJwtSecret } from './jwt-secret';

describe('resolveJwtSecret', () => {
  const strong = 'k3y-with-plenty-of-entropy-0123456789';

  it('returns a configured secret', () => {
    expect(resolveJwtSecret({ JWT_SECRET: `  ${strong}  ` } as NodeJS.ProcessEnv)).toBe(strong);
  });

  it('refuses to start without JWT_SECRET, even in development', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toThrow(/JWT_SECRET is required/);
    expect(() => resolveJwtSecret({ JWT_SECRET: '   ' } as NodeJS.ProcessEnv)).toThrow(/JWT_SECRET is required/);
  });

  it('rejects secrets shorter than 32 characters', () => {
    expect(() => resolveJwtSecret({ JWT_SECRET: 'short' } as NodeJS.ProcessEnv)).toThrow(/at least 32/);
  });

  it('rejects the previously hard-coded fallback and the .env.example placeholder', () => {
    expect(() =>
      resolveJwtSecret({ JWT_SECRET: 'development-only-secret-change-me' } as NodeJS.ProcessEnv),
    ).toThrow(/known placeholder/);
    expect(() =>
      resolveJwtSecret({
        JWT_SECRET: 'replace-with-a-long-random-secret-at-least-32-characters',
      } as NodeJS.ProcessEnv),
    ).toThrow(/known placeholder/);
  });
});
