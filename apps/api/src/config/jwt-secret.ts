export const MIN_JWT_SECRET_LENGTH = 32;

/** Values that appear in documentation or earlier defaults and must never be used as a signing key. */
const KNOWN_INSECURE_SECRETS = new Set([
  'replace-with-a-long-random-secret-at-least-32-characters',
  'development-only-secret-change-me',
]);

/**
 * Resolves the JWT signing secret. There is deliberately no fallback: every
 * environment, including local development, must set JWT_SECRET explicitly.
 * Throws at application start-up when the value is missing, too short or a
 * known placeholder.
 */
export function resolveJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = (env.JWT_SECRET ?? '').trim();
  if (!secret) {
    throw new Error('JWT_SECRET is required. Set a random value of at least 32 characters (see .env.example).');
  }
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long.`);
  }
  if (KNOWN_INSECURE_SECRETS.has(secret)) {
    throw new Error('JWT_SECRET is set to a known placeholder value. Generate a unique secret.');
  }
  return secret;
}
