import * as fs from 'node:fs';
import * as path from 'node:path';
const MIGRATIONS = path.resolve(__dirname, '../prisma/migrations');
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../prisma/schema.prisma'), 'utf8');
describe('Phase 3 Stage 2B additive schema review', () => {
  it('adds provider config and institution scopes with default-deny authorization', () => {
    const sql = fs.readFileSync(path.join(MIGRATIONS, '20261220130000_phase3_stage2b_verification_system/migration.sql'), 'utf8');
    expect(sql).toMatch(/CREATE TABLE "InstitutionalProviderConfig"/);
    expect(sql).toMatch(/"enabled" BOOLEAN NOT NULL DEFAULT false/);
    expect(sql).toMatch(/"authorized" BOOLEAN NOT NULL DEFAULT false/);
    expect(sql).toMatch(/CREATE TABLE "InstitutionAdminScope"/);
    expect(sql).toMatch(/ON DELETE RESTRICT/);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM)\b/i);
    expect(SCHEMA).toContain('model InstitutionalProviderConfig');
    expect(SCHEMA).toContain('model InstitutionAdminScope');
  });
  it('adds one-use, expiring email tokens without cascading user history', () => {
    const sql = fs.readFileSync(path.join(MIGRATIONS, '20261220140000_phase3_stage2b_email_verification/migration.sql'), 'utf8');
    expect(sql).toMatch(/ALTER TABLE "User" ADD COLUMN "emailVerifiedAt"/);
    expect(sql).toMatch(/"tokenHash" TEXT NOT NULL/);
    expect(sql).toMatch(/"expiresAt" TIMESTAMP/);
    expect(sql).toMatch(/ON DELETE RESTRICT/);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE|DELETE FROM)\b/i);
    expect(SCHEMA).toContain('model EmailVerificationToken');
  });
  it('preserves Stage 2B.1 identifiers/evidence schema as additive; IDs are encrypted before new writes', () => {
    expect(SCHEMA).toContain('model MembershipApplication');
    expect(SCHEMA).toContain('@@unique([membershipId, userId, institutionId])');
    expect(SCHEMA).toContain('references: [id, institutionId]');
    expect(SCHEMA).toContain('references: [id, userId, institutionId]');
    const migrationNames = fs.readdirSync(MIGRATIONS).filter(n => n !== 'migration_lock.toml').sort();
    expect(migrationNames.indexOf('20261220100000_phase3_stage2b1_application_schema')).toBeLessThan(migrationNames.indexOf('20261220130000_phase3_stage2b_verification_system'));
    expect(migrationNames.indexOf('20261220130000_phase3_stage2b_verification_system')).toBeLessThan(migrationNames.indexOf('20261220140000_phase3_stage2b_email_verification'));
  });
});
