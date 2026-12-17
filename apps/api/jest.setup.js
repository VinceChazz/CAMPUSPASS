// Loads .env (API dir first, then repository root) before any test module
// reads process.env. Existing environment variables are preserved.
require('reflect-metadata');
const { config } = require('dotenv');
const { resolve } = require('path');

config({
  quiet: true,
  path: [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '.env'),
    resolve(process.cwd(), '..', '..', '.env'),
  ],
});

// Test-only signing key. Application code has no fallback; tests that check
// the missing-secret behaviour remove this variable explicitly.
process.env.JWT_SECRET ||= 'jest-only-signing-key-0123456789abcdef';
