#!/usr/bin/env node
'use strict';

const { Client } = require('pg');

const IDENTITY_QUERY = `SELECT current_database() AS database_name,
       current_user AS current_user,
       inet_server_addr()::text AS server_address,
       inet_server_port() AS server_port`;

function assertFreshDatabaseConfig({ databaseUrl, expectedDatabaseName, optIn }) {
  if (optIn !== 'YES') {
    throw new Error('Refusing preflight: set CAMPUSPASS_FRESH_DB_BOOTSTRAP=YES explicitly.');
  }
  if (!databaseUrl) {
    throw new Error('Refusing preflight: DATABASE_URL is required.');
  }
  if (!expectedDatabaseName) {
    throw new Error('Refusing preflight: CAMPUSPASS_FRESH_DB_NAME is required.');
  }

  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('Refusing preflight: DATABASE_URL is not a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Refusing preflight: DATABASE_URL must use PostgreSQL.');
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!databaseName.startsWith('campuspass_fresh_')) {
    throw new Error('Refusing preflight: database name must start with campuspass_fresh_.');
  }
  if (expectedDatabaseName !== databaseName) {
    throw new Error('Refusing preflight: CAMPUSPASS_FRESH_DB_NAME must exactly match the DATABASE_URL database name.');
  }
  return { databaseName };
}

function verifyDatabaseIdentity(identity, expectedDatabaseName) {
  if (!identity || typeof identity.database_name !== 'string') {
    throw new Error('Refusing preflight: PostgreSQL database identity could not be verified.');
  }
  if (identity.database_name !== expectedDatabaseName) {
    throw new Error('Refusing preflight: connected PostgreSQL database does not match CAMPUSPASS_FRESH_DB_NAME.');
  }
  if (typeof identity.current_user !== 'string') {
    throw new Error('Refusing preflight: PostgreSQL current_user could not be verified.');
  }
  return {
    databaseName: identity.database_name,
    currentUser: identity.current_user,
    serverAddress: identity.server_address,
    serverPort: identity.server_port,
  };
}

async function preflightFreshDatabase(client, target) {
  const config = assertFreshDatabaseConfig(target);
  await client.connect();
  try {
    const result = await client.query(IDENTITY_QUERY);
    return verifyDatabaseIdentity(result.rows[0], config.databaseName);
  } finally {
    await client.end();
  }
}

async function runAfterPreflight(client, target, action) {
  const identity = await preflightFreshDatabase(client, target);
  if (typeof action !== 'function') {
    throw new Error('Refusing preflight: no post-preflight action was provided.');
  }
  await action(identity);
  return identity;
}

async function main() {
  const target = {
    databaseUrl: process.env.DATABASE_URL,
    expectedDatabaseName: process.env.CAMPUSPASS_FRESH_DB_NAME,
    optIn: process.env.CAMPUSPASS_FRESH_DB_BOOTSTRAP,
  };
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const identity = await preflightFreshDatabase(client, target);
  const serverAddress = identity.serverAddress ?? 'unix-socket';
  const serverPort = identity.serverPort ?? 'unknown';
  console.log(
    `Fresh database preflight passed: database=${identity.databaseName}, user=${identity.currentUser}, server=${serverAddress}:${serverPort}.`,
  );
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Fresh database preflight refused/failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  IDENTITY_QUERY,
  assertFreshDatabaseConfig,
  verifyDatabaseIdentity,
  preflightFreshDatabase,
  runAfterPreflight,
};
