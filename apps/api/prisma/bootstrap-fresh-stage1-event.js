#!/usr/bin/env node
'use strict';

const { Client } = require('pg');

const REQUIRED_MIGRATIONS = [
  '20261216145605_foundation',
  '20261216161000_phase2_event_management',
  '20261218064430_organizer_ownership_and_event_access',
];

// Every name below comes from the first migration's fixed schema. Identifiers
// are static (not caller-controlled) before they are interpolated into SQL.
const APPLICATION_TABLES = [
  'User',
  'UserProfile',
  'UserRole',
  'EventCategory',
  'Venue',
  'Event',
  'EventSchedule',
  'TicketType',
  'Booking',
  'BookingAttendee',
  'Ticket',
  'Payment',
  'Refund',
  'StaffAccount',
  'ScanRecord',
  'Notification',
  'AuditLog',
];

const FIXTURE = Object.freeze({
  event: Object.freeze({
    id: '178272f2-6ea7-402d-b2cb-2f42d6b7f912',
    slug: 'campuspass-test-event',
    title: 'CampusPass Test Event',
    description: 'A deterministic fixture event required to bootstrap a fresh CampusPass database.',
    status: 'PUBLISHED',
    categoryId: '70000000-0000-4000-8000-000000000001',
    venueId: '70000000-0000-4000-8000-000000000002',
    maxCapacity: 500,
    featured: false,
    registrationOpensAt: null,
    registrationDeadline: null,
    access: 'INSTITUTION_ONLY',
    organizerId: null,
  }),
  category: Object.freeze({
    id: '70000000-0000-4000-8000-000000000001',
    name: 'Technical Festivals',
  }),
  venue: Object.freeze({
    id: '70000000-0000-4000-8000-000000000002',
    name: 'CampusPass Main Auditorium',
    address: 'Vadlamudi, Guntur, Andhra Pradesh, India',
    capacity: 500,
  }),
  schedule: Object.freeze({
    id: '70000000-0000-4000-8000-000000000003',
    startsAt: '2030-01-01 10:00:00.000',
    endsAt: '2030-01-01 12:00:00.000',
  }),
  ticketType: Object.freeze({
    id: '70000000-0000-4000-8000-000000000004',
    name: 'general',
    description: null,
    price: '0.00',
    capacity: 50,
    soldCount: 0,
    salesStartsAt: null,
    salesEndsAt: null,
  }),
});

function assertDisposableTarget({ databaseUrl, optIn, expectedDatabaseName }) {
  if (optIn !== 'YES') {
    throw new Error('Refusing bootstrap: set CAMPUSPASS_FRESH_DB_BOOTSTRAP=YES explicitly.');
  }
  if (!databaseUrl) throw new Error('Refusing bootstrap: DATABASE_URL is required.');

  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('Refusing bootstrap: DATABASE_URL is not a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    throw new Error('Refusing bootstrap: DATABASE_URL must use PostgreSQL.');
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
  if (!databaseName.startsWith('campuspass_fresh_')) {
    throw new Error('Refusing bootstrap: database name must start with campuspass_fresh_.');
  }
  if (expectedDatabaseName !== databaseName) {
    throw new Error('Refusing bootstrap: CAMPUSPASS_FRESH_DB_NAME must exactly match the DATABASE_URL database name.');
  }
  return { databaseName };
}

function verifyDatabaseIdentity(identity, expectedDatabaseName) {
  if (!identity || typeof identity.database_name !== 'string') {
    throw new Error('Refusing bootstrap: PostgreSQL database identity could not be verified.');
  }
  if (identity.database_name !== expectedDatabaseName) {
    throw new Error('Refusing bootstrap: connected PostgreSQL database does not match CAMPUSPASS_FRESH_DB_NAME.');
  }
  return {
    databaseName: identity.database_name,
    currentUser: identity.current_user,
    serverAddress: identity.server_address,
    serverPort: identity.server_port,
  };
}

function assertMigrationHistory(rows) {
  if (!Array.isArray(rows) || rows.length !== REQUIRED_MIGRATIONS.length) {
    throw new Error('Refusing bootstrap: expected exactly the first three CampusPass migrations and no others.');
  }
  for (let index = 0; index < REQUIRED_MIGRATIONS.length; index += 1) {
    const row = rows[index];
    if (
      row.migration_name !== REQUIRED_MIGRATIONS[index] ||
      !row.finished_at ||
      row.rolled_back_at !== null
    ) {
      throw new Error('Refusing bootstrap: migration history is not exactly the first three successfully applied migrations.');
    }
  }
}

function isEqual(value, expected) {
  if (expected === null) return value === null || value === undefined;
  if (typeof expected === 'number') return Number(value) === expected;
  if (typeof expected === 'boolean') return value === expected;
  return String(value) === String(expected);
}

function rowMatches(actual, expected, keys) {
  return Boolean(actual) && keys.every((key) => isEqual(actual[key], expected[key]));
}

function expectedCounts() {
  return Object.fromEntries(APPLICATION_TABLES.map((table) => [table, 0]));
}

function countsAreEmpty(counts) {
  return APPLICATION_TABLES.every((table) => Number(counts[table] ?? 0) === 0);
}

function countsAreFixtureOnly(counts) {
  const expected = expectedCounts();
  expected.EventCategory = 1;
  expected.Venue = 1;
  expected.Event = 1;
  expected.EventSchedule = 1;
  expected.TicketType = 1;
  return APPLICATION_TABLES.every((table) => Number(counts[table] ?? 0) === expected[table]);
}

function classifyState(state) {
  const { counts, eventById, eventBySlug, category, venue, schedules, ticketTypes } = state;
  if (!eventById) {
    if (eventBySlug) throw new Error('Refusing bootstrap: the expected slug is already used by a different event ID.');
    if (!countsAreEmpty(counts)) {
      throw new Error('Refusing bootstrap: database contains application rows; no event records will be changed.');
    }
    return 'create';
  }

  const eventKeys = Object.keys(FIXTURE.event);
  if (!rowMatches(eventById, FIXTURE.event, eventKeys)) {
    throw new Error('Refusing bootstrap: the expected event ID contains conflicting data.');
  }
  if (!eventBySlug || !isEqual(eventBySlug.id, FIXTURE.event.id)) {
    throw new Error('Refusing bootstrap: the expected slug does not resolve to the expected event ID.');
  }

  if (!rowMatches(category, FIXTURE.category, ['id', 'name'])) {
    throw new Error('Refusing bootstrap: fixture category is missing or conflicts with expected data.');
  }
  if (!rowMatches(venue, FIXTURE.venue, ['id', 'name', 'address', 'capacity'])) {
    throw new Error('Refusing bootstrap: fixture venue is missing or conflicts with expected data.');
  }
  if (!Array.isArray(schedules) || schedules.length !== 1) {
    throw new Error('Refusing bootstrap: fixture schedule is missing or additional schedules exist.');
  }
  const schedule = schedules[0];
  if (
    !isEqual(schedule.id, FIXTURE.schedule.id) ||
    !isEqual(schedule.startsAt, FIXTURE.schedule.startsAt) ||
    !isEqual(schedule.endsAt, FIXTURE.schedule.endsAt)
  ) {
    throw new Error('Refusing bootstrap: fixture schedule contains conflicting data.');
  }
  if (!Array.isArray(ticketTypes) || ticketTypes.length !== 1 ||
      !rowMatches(ticketTypes[0], FIXTURE.ticketType, Object.keys(FIXTURE.ticketType))) {
    throw new Error('Refusing bootstrap: fixture ticket type is missing or conflicting.');
  }
  if (!countsAreFixtureOnly(counts)) {
    throw new Error('Refusing bootstrap: database contains rows beyond the exact bootstrap fixture.');
  }
  return 'already-present';
}

async function readCounts(client) {
  const entries = await Promise.all(APPLICATION_TABLES.map(async (table) => {
    const result = await client.query(`SELECT count(*)::int AS count FROM "${table}"`);
    return [table, Number(result.rows[0].count)];
  }));
  return Object.fromEntries(entries);
}

async function readFixtureState(client) {
  const eventColumns = `
    "id", "slug", "title", "description", "status"::text AS "status",
    "categoryId", "venueId", "maxCapacity", "featured",
    "registrationOpensAt", "registrationDeadline",
    "access"::text AS "access", "organizerId"`;
  const eventById = (await client.query(
    `SELECT ${eventColumns} FROM "Event" WHERE "id" = $1::uuid`, [FIXTURE.event.id],
  )).rows[0] ?? null;
  const eventBySlug = (await client.query(
    `SELECT "id", "slug" FROM "Event" WHERE "slug" = $1`, [FIXTURE.event.slug],
  )).rows[0] ?? null;
  const category = (await client.query(
    'SELECT "id", "name" FROM "EventCategory" WHERE "id" = $1::uuid', [FIXTURE.category.id],
  )).rows[0] ?? null;
  const venue = (await client.query(
    'SELECT "id", "name", "address", "capacity" FROM "Venue" WHERE "id" = $1::uuid', [FIXTURE.venue.id],
  )).rows[0] ?? null;
  const schedules = (await client.query(
    `SELECT "id", to_char("startsAt", 'YYYY-MM-DD HH24:MI:SS.MS') AS "startsAt",
            to_char("endsAt", 'YYYY-MM-DD HH24:MI:SS.MS') AS "endsAt"
     FROM "EventSchedule" WHERE "eventId" = $1::uuid ORDER BY "id"`, [FIXTURE.event.id],
  )).rows;
  const ticketTypes = (await client.query(
    `SELECT "id", "name", "description", "price"::text AS "price", "capacity", "soldCount",
            "salesStartsAt", "salesEndsAt"
     FROM "TicketType" WHERE "eventId" = $1::uuid ORDER BY "id"`, [FIXTURE.event.id],
  )).rows;
  return { counts: await readCounts(client), eventById, eventBySlug, category, venue, schedules, ticketTypes };
}

async function insertFixture(client) {
  await client.query(
    'INSERT INTO "EventCategory" ("id", "name") VALUES ($1::uuid, $2)',
    [FIXTURE.category.id, FIXTURE.category.name],
  );
  await client.query(
    'INSERT INTO "Venue" ("id", "name", "address", "capacity") VALUES ($1::uuid, $2, $3, $4)',
    [FIXTURE.venue.id, FIXTURE.venue.name, FIXTURE.venue.address, FIXTURE.venue.capacity],
  );
  await client.query(
    `INSERT INTO "Event" (
       "id", "slug", "title", "description", "status", "categoryId", "venueId",
       "registrationDeadline", "cancellationPolicy", "rules", "createdAt", "updatedAt",
       "maxCapacity", "featured", "registrationOpensAt", "access", "organizerId"
     ) VALUES (
       $1::uuid, $2, $3, $4, $5::"EventStatus", $6::uuid, $7::uuid,
       NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
       $8, $9, NULL, $10::"EventAccess", NULL
     )`,
    [
      FIXTURE.event.id,
      FIXTURE.event.slug,
      FIXTURE.event.title,
      FIXTURE.event.description,
      FIXTURE.event.status,
      FIXTURE.event.categoryId,
      FIXTURE.event.venueId,
      FIXTURE.event.maxCapacity,
      FIXTURE.event.featured,
      FIXTURE.event.access,
    ],
  );
  await client.query(
    `INSERT INTO "EventSchedule" ("id", "eventId", "startsAt", "endsAt")
     VALUES ($1::uuid, $2::uuid, $3::timestamp, $4::timestamp)`,
    [FIXTURE.schedule.id, FIXTURE.event.id, FIXTURE.schedule.startsAt, FIXTURE.schedule.endsAt],
  );
  await client.query(
    `INSERT INTO "TicketType" (
       "id", "eventId", "name", "description", "price", "capacity", "soldCount",
       "salesStartsAt", "salesEndsAt"
     ) VALUES ($1::uuid, $2::uuid, $3, NULL, $4::decimal(10,2), $5, $6, NULL, NULL)`,
    [
      FIXTURE.ticketType.id,
      FIXTURE.event.id,
      FIXTURE.ticketType.name,
      FIXTURE.ticketType.price,
      FIXTURE.ticketType.capacity,
      FIXTURE.ticketType.soldCount,
    ],
  );
}

async function bootstrap(client, target) {
  assertDisposableTarget(target);
  await client.connect();
  let transactionOpen = false;
  try {
    const identity = await client.query(
      `SELECT current_database() AS database_name,
              current_user AS current_user,
              inet_server_addr()::text AS server_address,
              inet_server_port() AS server_port`,
    );
    const verifiedIdentity = verifyDatabaseIdentity(identity.rows[0], target.expectedDatabaseName);

    await client.query('BEGIN');
    transactionOpen = true;
    await client.query("SELECT pg_advisory_xact_lock(hashtext('campuspass:fresh-stage1-event')::bigint)");

    const migrations = await client.query(
      `SELECT migration_name, finished_at, rolled_back_at
       FROM "_prisma_migrations" ORDER BY started_at, migration_name`,
    );
    assertMigrationHistory(migrations.rows);

    const state = await readFixtureState(client);
    const decision = classifyState(state);
    if (decision === 'create') {
      await insertFixture(client);
      const insertedState = await readFixtureState(client);
      if (classifyState(insertedState) !== 'already-present') {
        throw new Error('Bootstrap fixture verification failed.');
      }
    }

    await client.query('COMMIT');
    transactionOpen = false;
    return { databaseName: verifiedIdentity.databaseName, result: decision };
  } catch (error) {
    if (transactionOpen) {
      await client.query('ROLLBACK').catch(() => undefined);
    }
    throw error;
  } finally {
    await client.end();
  }
}

async function main() {
  const target = {
    databaseUrl: process.env.DATABASE_URL,
    optIn: process.env.CAMPUSPASS_FRESH_DB_BOOTSTRAP,
    expectedDatabaseName: process.env.CAMPUSPASS_FRESH_DB_NAME,
  };
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const result = await bootstrap(client, target);
  console.log(`Fresh-install event bootstrap ${result.result} for ${result.databaseName}.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Fresh-install event bootstrap refused/failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  APPLICATION_TABLES,
  FIXTURE,
  REQUIRED_MIGRATIONS,
  assertDisposableTarget,
  verifyDatabaseIdentity,
  assertMigrationHistory,
  classifyState,
  bootstrap,
};
