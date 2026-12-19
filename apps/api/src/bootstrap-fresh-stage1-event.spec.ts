export {};

const {
  APPLICATION_TABLES,
  FIXTURE,
  REQUIRED_MIGRATIONS,
  assertDisposableTarget,
  verifyDatabaseIdentity,
  assertMigrationHistory,
  classifyState,
  bootstrap,
} = require('../prisma/bootstrap-fresh-stage1-event.js');

function emptyCounts() {
  return Object.fromEntries(APPLICATION_TABLES.map((table: string) => [table, 0]));
}

function fixtureState() {
  const counts = emptyCounts();
  counts.EventCategory = 1;
  counts.Venue = 1;
  counts.Event = 1;
  counts.EventSchedule = 1;
  counts.TicketType = 1;
  return {
    counts,
    eventById: { ...FIXTURE.event },
    eventBySlug: { id: FIXTURE.event.id, slug: FIXTURE.event.slug },
    category: { ...FIXTURE.category },
    venue: { ...FIXTURE.venue },
    schedules: [{
      id: FIXTURE.schedule.id,
      startsAt: FIXTURE.schedule.startsAt,
      endsAt: FIXTURE.schedule.endsAt,
    }],
    ticketTypes: [{ ...FIXTURE.ticketType }],
  };
}

function migrationRows() {
  return REQUIRED_MIGRATIONS.map((migration_name: string) => ({
    migration_name,
    finished_at: new Date('2026-12-01T00:00:00Z'),
    rolled_back_at: null,
  }));
}

function fakeClient(initialState: any) {
  const state = { ...initialState };
  const inserted: string[] = [];
  const client = {
    connect: jest.fn(async () => undefined),
    end: jest.fn(async () => undefined),
    query: jest.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('current_database()')) {
        return {
          rows: [{
            database_name: SAFE_TARGET.expectedDatabaseName,
            current_user: 'campuspass',
            server_address: '127.0.0.1',
            server_port: 5432,
          }],
        };
      }
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('pg_advisory_xact_lock')) {
        return { rows: [] };
      }
      if (sql.includes('FROM "_prisma_migrations"')) return { rows: migrationRows() };
      if (sql.includes('count(*)::int')) {
        const table = sql.match(/FROM "([A-Za-z]+)"/)?.[1] ?? '';
        return { rows: [{ count: state.counts[table] ?? 0 }] };
      }
      if (sql.includes('FROM "Event" WHERE "id"')) return { rows: state.eventById ? [state.eventById] : [] };
      if (sql.includes('FROM "Event" WHERE "slug"')) return { rows: state.eventBySlug ? [state.eventBySlug] : [] };
      if (sql.includes('FROM "EventCategory"')) return { rows: state.category ? [state.category] : [] };
      if (sql.includes('FROM "Venue"')) return { rows: state.venue ? [state.venue] : [] };
      if (sql.includes('FROM "EventSchedule"')) return { rows: state.schedules };
      if (sql.includes('FROM "TicketType"')) return { rows: state.ticketTypes };
      if (sql.startsWith('INSERT INTO')) {
        inserted.push(sql.match(/INSERT INTO "([A-Za-z]+)"/)?.[1] ?? 'unknown');
        Object.assign(state, fixtureState());
        return { rows: [] };
      }
      throw new Error(`Unexpected query in bootstrap unit test: ${sql}`);
    }),
  };
  return { client, inserted, state };
}

const SAFE_TARGET = {
  databaseUrl: 'postgresql://test:test@127.0.0.1:5432/campuspass_fresh_bootstrap_test',
  optIn: 'YES',
  expectedDatabaseName: 'campuspass_fresh_bootstrap_test',
};

describe('fresh Stage 1 event bootstrap safety', () => {
  it('rejects a PostgreSQL database identity mismatch', () => {
    expect(() => verifyDatabaseIdentity({
      database_name: 'campuspass',
      current_user: 'campuspass',
      server_address: '127.0.0.1',
      server_port: 5432,
    }, 'campuspass_fresh_bootstrap_test')).toThrow(/does not match/);
  });

  it('accepts the exact PostgreSQL database identity', () => {
    expect(verifyDatabaseIdentity({
      database_name: 'campuspass_fresh_bootstrap_test',
      current_user: 'campuspass',
      server_address: '127.0.0.1',
      server_port: 5432,
    }, 'campuspass_fresh_bootstrap_test')).toMatchObject({
      databaseName: 'campuspass_fresh_bootstrap_test',
    });
  });

  it('stops before migration or fixture queries when the connected database identity mismatches', async () => {
    const client = {
      connect: jest.fn(async () => undefined),
      end: jest.fn(async () => undefined),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('current_database()')) {
          return {
            rows: [{
              database_name: 'campuspass',
              current_user: 'campuspass',
              server_address: '127.0.0.1',
              server_port: 5432,
            }],
          };
        }
        throw new Error(`Unexpected query before identity verification: ${sql}`);
      }),
    };

    await expect(bootstrap(client as any, SAFE_TARGET)).rejects.toThrow(/does not match/);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it('requires explicit opt-in, a disposable database prefix, and an exact database-name confirmation', () => {
    expect(() => assertDisposableTarget({ ...SAFE_TARGET, optIn: undefined })).toThrow(/explicitly/);
    expect(() => assertDisposableTarget({
      ...SAFE_TARGET,
      databaseUrl: 'postgresql://test:test@127.0.0.1:5432/campuspass',
      expectedDatabaseName: 'campuspass',
    })).toThrow(/campuspass_fresh_/);
    expect(() => assertDisposableTarget({ ...SAFE_TARGET, expectedDatabaseName: 'campuspass_fresh_other' }))
      .toThrow(/exactly match/);
  });

  it('accepts only the first three migrations, fully applied and not rolled back', () => {
    expect(() => assertMigrationHistory(migrationRows())).not.toThrow();
    expect(() => assertMigrationHistory(migrationRows().slice(0, 2))).toThrow(/exactly the first three/);
    const failed = migrationRows();
    failed[2].finished_at = null;
    expect(() => assertMigrationHistory(failed)).toThrow(/successfully applied/);
    const rolledBack = migrationRows();
    rolledBack[0].rolled_back_at = new Date();
    expect(() => assertMigrationHistory(rolledBack)).toThrow(/successfully applied/);
  });

  it('classifies an entirely empty first-three-migrations database as safe to bootstrap', () => {
    expect(classifyState({
      counts: emptyCounts(),
      eventById: null,
      eventBySlug: null,
      category: null,
      venue: null,
      schedules: [],
      ticketTypes: [],
    })).toBe('create');
  });

  it('refuses conflicting event IDs, slug collisions, partial state, and unrelated rows', () => {
    const conflicting = fixtureState();
    conflicting.eventById.title = 'Not the expected fixture';
    expect(() => classifyState(conflicting)).toThrow(/conflicting data/);

    const slugCollision = {
      counts: emptyCounts(),
      eventById: null,
      eventBySlug: { id: '99999999-9999-4999-8999-999999999999', slug: FIXTURE.event.slug },
      category: null,
      venue: null,
      schedules: [],
      ticketTypes: [],
    };
    expect(() => classifyState(slugCollision)).toThrow(/slug is already used/);

    const unrelated = {
      counts: { ...emptyCounts(), User: 1 },
      eventById: null,
      eventBySlug: null,
      category: null,
      venue: null,
      schedules: [],
      ticketTypes: [],
    };
    expect(() => classifyState(unrelated)).toThrow(/contains application rows/);

    const extra = fixtureState();
    extra.counts.Event = 2;
    expect(() => classifyState(extra)).toThrow(/beyond the exact bootstrap fixture/);
  });

  it('is idempotent: inserts the fixture once and recognizes only that exact state on rerun', async () => {
    const { client, inserted } = fakeClient({
      counts: emptyCounts(),
      eventById: null,
      eventBySlug: null,
      category: null,
      venue: null,
      schedules: [],
      ticketTypes: [],
    });
    await expect(bootstrap(client, SAFE_TARGET)).resolves.toMatchObject({ result: 'create' });
    expect(inserted).toEqual(['EventCategory', 'Venue', 'Event', 'EventSchedule', 'TicketType']);

    await expect(bootstrap(client, SAFE_TARGET)).resolves.toMatchObject({ result: 'already-present' });
    expect(inserted).toHaveLength(5);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });
});
