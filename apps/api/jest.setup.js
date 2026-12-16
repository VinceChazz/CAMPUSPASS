// Loads .env (API dir first, then repository root) before any test module
// reads process.env. Existing environment variables are preserved.
require('reflect-metadata');
const { config } = require('dotenv');
const { resolve } = require('path');

config({
  path: [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '..', '.env'),
    resolve(process.cwd(), '..', '..', '.env'),
  ],
});
