export {};

const {
  IDENTITY_QUERY,
  assertFreshDatabaseConfig,
  verifyDatabaseIdentity,
  preflightFreshDatabase,
  runAfterPreflight,
} = require('../prisma/fresh-db-preflight.js');

const SAFE_TARGET = {
  databaseUrl: 'postgresql://test:test@127.0.0.1:5432/campuspass_fresh_bootstrap_test',
  optIn: 'YES',
  expectedDatabaseName: 'campuspass_fresh_bootstrap_test',
};

function fakeIdentityClient(databaseName = SAFE_TARGET.expectedDatabaseName) {
  return {
    connect: jest.fn(async () => undefined),
    end: jest.fn(async () => undefined),
    query: jest.fn(async (sql: string) => {
      expect(sql).toBe(IDENTITY_QUERY);
      return {
        rows: [{
          database_name: databaseName,
          current_user: 'campuspass',
          server_address: '127.0.0.1',
          server_port: 5432,
        }],
      };
    }),
  };
}

describe('fresh database preflight', () => {
  it('requires explicit opt-in and all required configuration', () => {
    expect(() => assertFreshDatabaseConfig({ ...SAFE_TARGET, optIn: undefined }))
      .toThrow(/explicitly/);
    expect(() => assertFreshDatabaseConfig({ ...SAFE_TARGET, databaseUrl: undefined }))
      .toThrow(/DATABASE_URL is required/);
    expect(() => assertFreshDatabaseConfig({ ...SAFE_TARGET, expectedDatabaseName: undefined }))
      .toThrow(/CAMPUSPASS_FRESH_DB_NAME is required/);
  });

  it('rejects invalid, non-PostgreSQL and non-disposable database URLs', () => {
    expect(() => assertFreshDatabaseConfig({ ...SAFE_TARGET, databaseUrl: 'not-a-url' }))
      .toThrow(/not a valid PostgreSQL URL/);
    expect(() => assertFreshDatabaseConfig({
      ...SAFE_TARGET,
      databaseUrl: 'mysql://test:test@127.0.0.1:3306/campuspass_fresh_test',
      expectedDatabaseName: 'campuspass_fresh_test',
    })).toThrow(/must use PostgreSQL/);
    expect(() => assertFreshDatabaseConfig({
      ...SAFE_TARGET,
      databaseUrl: 'postgresql://test:test@127.0.0.1:5432/campuspass',
      expectedDatabaseName: 'campuspass',
    })).toThrow(/campuspass_fresh_/);
  });

  it('requires CAMPUSPASS_FRESH_DB_NAME to exactly match the URL database name', () => {
    expect(() => assertFreshDatabaseConfig({
      ...SAFE_TARGET,
      expectedDatabaseName: 'campuspass_fresh_other',
    })).toThrow(/exactly match/);
  });

  it('accepts successful database identity verification', async () => {
    const client = fakeIdentityClient();
    await expect(preflightFreshDatabase(client as any, SAFE_TARGET)).resolves.toMatchObject({
      databaseName: 'campuspass_fresh_bootstrap_test',
      currentUser: 'campuspass',
      serverAddress: '127.0.0.1',
      serverPort: 5432,
    });
    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it('rejects database identity mismatch', () => {
    expect(() => verifyDatabaseIdentity({
      database_name: 'campuspass',
      current_user: 'campuspass',
      server_address: '127.0.0.1',
      server_port: 5432,
    }, 'campuspass_fresh_bootstrap_test')).toThrow(/does not match/);
  });

  it('aborts before a migration action when database identity mismatches', async () => {
    const client = fakeIdentityClient('campuspass');
    const migrationAction = jest.fn(async () => undefined);

    await expect(runAfterPreflight(client as any, SAFE_TARGET, migrationAction))
      .rejects.toThrow(/does not match/);
    expect(migrationAction).not.toHaveBeenCalled();
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it('runs a post-preflight action only after successful identity verification', async () => {
    const client = fakeIdentityClient();
    const migrationAction = jest.fn(async () => 'migrated');

    await expect(runAfterPreflight(client as any, SAFE_TARGET, migrationAction))
      .resolves.toBeDefined();
    expect(migrationAction).toHaveBeenCalledTimes(1);
  });

  it('uses only a read-only identity SELECT and no DDL or DML', () => {
    expect(IDENTITY_QUERY).toContain('SELECT');
    expect(IDENTITY_QUERY).toContain('current_database()');
    expect(IDENTITY_QUERY).toContain('current_user');
    expect(IDENTITY_QUERY).toContain('inet_server_addr()');
    expect(IDENTITY_QUERY).toContain('inet_server_port()');
    expect(IDENTITY_QUERY).not.toMatch(/\b(BEGIN|COMMIT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE)\b/i);
  });
});
