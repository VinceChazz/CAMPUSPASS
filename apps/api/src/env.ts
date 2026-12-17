import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';

/**
 * Loads configuration before any module reads process.env.
 * Tries the API working directory first, then the repository root (where
 * `.env.example` lives per the README), then one level above that.
 * Existing environment variables always win over file values.
 */
loadEnv({
  path: [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '.env'),
    resolve(process.cwd(), '..', '..', '.env'),
  ],
});
