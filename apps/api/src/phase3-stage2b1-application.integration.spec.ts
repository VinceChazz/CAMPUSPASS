import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  ApplicationStatus,
  EvidenceStatus,
  VerificationJobStatus,
  VerificationOutcome,
  VerificationSourceKind,
} from '@prisma/client';
import { PrismaService } from './prisma.service';

/**
 * Phase 3 Stage 2B.1 — student membership application and evidence schema.
 *
 * The "migration SQL review" block runs without a database and asserts the
 * schema/migration artifacts. The behavioural block is opt-in
 * (RUN_DB_INTEGRATION=1 + DATABASE_URL) and must only ever run against a
 * disposable test database, never a developer's main database.
 */
const dbEnabled = process.env.RUN_DB_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
const describeIf = dbEnabled ? describe : describe.skip;

const MIGRATIONS_DIR = path.resolve(__dirname, '../prisma/migrations');
const SCHEMA_PATH = path.resolve(__dirname, '../prisma/schema.prisma');
const NEW_MIGRATION_DIR = '20261220100000_phase3_stage2b1_application_schema';

const OPEN_APPLICATION_STATUSES = ['SUBMITTED', 'PROCESSING', 'NEEDS_RESUBMISSION', 'REVIEW_REQUIRED'];
const ACTIVE_JOB_STATUSES = ['PENDING', 'PROCESSING', 'RETRY_WAIT'];

const NEW_TABLES = [
  'MembershipApplication',
  'ApplicationEvidence',
  'VerificationAttempt',
  'VerificationJob',
];

function readMigrationSql(): string {
  const dir = path.join(MIGRATIONS_DIR, NEW_MIGRATION_DIR);
  return fs.readFileSync(path.join(dir, 'migration.sql'), 'utf8');
}

function readSchema(): string {
  return fs.readFileSync(SCHEMA_PATH, 'utf8');
}

function modelBlock(schema: string, model: string): string {
  const start = schema.indexOf(`model ${model} {`);
  if (start < 0) throw new Error(`Model ${model} is missing from schema.prisma`);
  const end = schema.indexOf('\n}', start);
  if (end < 0) throw new Error(`Model ${model} block is not terminated`);
  return schema.slice(start, end);
}

/** Removes `//` line comments so assertions inspect field/relation text only. */
function stripComments(block: string): string {
  return block
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
}

/** Removes `--` SQL comments so assertions inspect executable statements only. */
function stripSqlComments(sql: string): string {
  return sql.replace(/^\s*--.*$/gm, '');
}

function sqlEnumValues(sql: string, name: string): string[] {
  const match = sql.match(new RegExp(`CREATE TYPE "${name}" AS ENUM \\(([^)]*)\\);`));
  if (!match) throw new Error(`Migration does not create enum ${name}`);
  return [...match[1].matchAll(/'([A-Z_]+)'/g)].map((entry) => entry[1]);
}

function partialIndexStatuses(sql: string, indexName: string): string[] {
  const match = sql.match(
    new RegExp(`CREATE UNIQUE INDEX "${indexName}"[\\s\\S]*?WHERE "status" IN \\(([^)]*)\\);`),
  );
  if (!match) throw new Error(`Migration does not create partial unique index ${indexName}`);
  return [...match[1].matchAll(/'([A-Z_]+)'/g)].map((entry) => entry[1]);
}

describe('Phase 3 Stage 2B.1 application schema review', () => {
  it('defines the approved ApplicationStatus lifecycle without a DRAFT state', () => {
    expect(Object.values(ApplicationStatus)).toEqual([
      'SUBMITTED',
      'PROCESSING',
      'NEEDS_RESUBMISSION',
      'REVIEW_REQUIRED',
      'APPROVED',
      'REJECTED',
      'WITHDRAWN',
    ]);
    expect(Object.values(ApplicationStatus)).not.toContain('DRAFT');
  });

  it('defines the evidence, source, outcome and job enums with the approved values', () => {
    expect(Object.values(EvidenceStatus)).toEqual([
      'UPLOADED',
      'SCAN_PENDING',
      'SCAN_FAILED',
      'READY',
      'EXTRACTED',
      'EXTRACTION_FAILED',
      'DELETED',
    ]);
    expect(Object.values(VerificationSourceKind)).toEqual([
      'INSTITUTIONAL_API',
      'ROSTER_IMPORT',
      'DOCUMENT_OCR',
      'DOCUMENT_QR',
      'ADMIN_REVIEW',
    ]);
    expect(Object.values(VerificationOutcome)).toEqual([
      'MATCH',
      'NO_MATCH',
      'INCONCLUSIVE',
      'SOURCE_UNAVAILABLE',
      'INVALID_EVIDENCE',
      'SKIPPED',
    ]);
    expect(Object.values(VerificationJobStatus)).toEqual([
      'PENDING',
      'PROCESSING',
      'COMPLETED',
      'RETRY_WAIT',
      'FAILED',
      'DEAD_LETTER',
      'CANCELLED',
    ]);
  });

  it('models applications with the required fields, defaults and student identifier', () => {
    const block = modelBlock(readSchema(), 'MembershipApplication');
    expect(block).toMatch(/^\s*userId\s+String\s+@db\.Uuid$/m);
    expect(block).toMatch(/^\s*institutionId\s+String\s+@db\.Uuid$/m);
    expect(block).toMatch(/^\s*departmentId\s+String\?\s+@db\.Uuid$/m);
    expect(block).toMatch(/^\s*studentId\s+String\s*$/m);
    expect(block).toMatch(/status\s+ApplicationStatus\s+@default\(SUBMITTED\)/);
    expect(block).toMatch(/submissionCount\s+Int\s+@default\(1\)/);
    expect(block).toMatch(/submittedAt\s+DateTime\s+@default\(now\(\)\)/);
    expect(block).toMatch(/lastSubmittedAt\s+DateTime\s+@default\(now\(\)\)/);
    expect(block).toMatch(/decidedAt\s+DateTime\?/);
    expect(block).toMatch(/decidedById\s+String\?\s+@db\.Uuid/);
    expect(block).toMatch(/membershipId\s+String\?\s+@db\.Uuid/);
  });

  it('keeps application status strictly separate from membership status', () => {
    const schema = readSchema();
    const applicationBlock = modelBlock(schema, 'MembershipApplication');
    const membershipBlock = modelBlock(schema, 'InstitutionMembership');
    expect(applicationBlock).toMatch(/status\s+ApplicationStatus\s+@default\(SUBMITTED\)/);
    expect(applicationBlock).not.toContain('MembershipStatus');
    expect(membershipBlock).toMatch(/status\s+MembershipStatus\s+@default\(PENDING\)/);
    expect(membershipBlock).not.toContain('ApplicationStatus');
  });

  it('uses Restrict on every relation of the application aggregate', () => {
    const schema = readSchema();
    const relations: string[] = [];
    for (const model of NEW_TABLES) {
      relations.push(...(modelBlock(schema, model).match(/@relation\([^)]*\)/g) ?? []));
    }
    expect(relations).toHaveLength(8);
    for (const relation of relations) {
      expect(relation).toContain('onDelete: Restrict');
    }
  });

  it('binds department to institution compositionally and the membership link restrictively', () => {
    const block = modelBlock(readSchema(), 'MembershipApplication');
    expect(block).toMatch(
      /department\s+Department\?\s+@relation\(fields: \[departmentId, institutionId\], references: \[id, institutionId\], onDelete: Restrict\)/,
    );
    expect(block).toMatch(
      /membership\s+InstitutionMembership\?\s+@relation\(fields: \[membershipId, userId, institutionId\], references: \[id, userId, institutionId\], onDelete: Restrict\)/,
    );
    // The composite foreign key requires the composite unique key on Department,
    // which Stage 2A already provides.
    expect(modelBlock(readSchema(), 'Department')).toContain('@@unique([id, institutionId])');
    // ...and the composite unique key on InstitutionMembership that makes the
    // application-to-membership binding and its one-to-one cardinality valid.
    expect(modelBlock(readSchema(), 'InstitutionMembership')).toContain(
      '@@unique([id, userId, institutionId])',
    );
  });

  it('enforces one-to-one application-to-membership linkage while allowing unlinked applications', () => {
    const sql = readMigrationSql();
    expect(sql).toContain('CREATE UNIQUE INDEX "InstitutionMembership_id_userId_institutionId_key"');
    expect(sql).toContain('ON "InstitutionMembership"("id", "userId", "institutionId")');
    expect(sql).toContain(
      'CREATE UNIQUE INDEX "MembershipApplication_membershipId_userId_institutionId_key"',
    );
    expect(sql).toContain('ON "MembershipApplication"("membershipId", "userId", "institutionId")');
    // Multiple NULL membershipId values must stay permitted: no statement may
    // opt into NULLS NOT DISTINCT (checked on executable statements only, so
    // explanatory comments do not interfere).
    expect(stripSqlComments(sql)).not.toMatch(/NULLS NOT DISTINCT/i);

    const applicationBlock = modelBlock(readSchema(), 'MembershipApplication');
    expect(applicationBlock).toContain('@@unique([membershipId, userId, institutionId])');
    expect(applicationBlock).toMatch(/^\s*membershipId\s+String\?\s+@db\.Uuid\s*$/m);

    const membershipBlock = modelBlock(readSchema(), 'InstitutionMembership');
    expect(membershipBlock).toContain('application       MembershipApplication?');
    expect(membershipBlock).not.toContain('applications      MembershipApplication[]');
  });

  it('stores evidence only as opaque private keys with separable byte-deletion metadata', () => {
    const block = stripComments(modelBlock(readSchema(), 'ApplicationEvidence'));
    expect(block).toMatch(/^\s*storageKey\s+String\s*$/m);
    expect(block).toMatch(/^\s*sha256\s+String\s*$/m);
    expect(block).toMatch(/^\s*contentType\s+String\s*$/m);
    expect(block).toMatch(/^\s*sizeBytes\s+Int\s*$/m);
    expect(block).toMatch(/^\s*deletedAt\s+DateTime\?\s*$/m);
    expect(block).toMatch(/status\s+EvidenceStatus\s+@default\(UPLOADED\)/);
    // No URL, filename or byte columns may exist on evidence records.
    expect(block).not.toMatch(/url|fileName|originalName|image/i);
  });

  it('creates enums in the migration identical to the schema enums', () => {
    const sql = readMigrationSql();
    expect(sqlEnumValues(sql, 'ApplicationStatus')).toEqual(Object.values(ApplicationStatus));
    expect(sqlEnumValues(sql, 'EvidenceStatus')).toEqual(Object.values(EvidenceStatus));
    expect(sqlEnumValues(sql, 'VerificationSourceKind')).toEqual(Object.values(VerificationSourceKind));
    expect(sqlEnumValues(sql, 'VerificationOutcome')).toEqual(Object.values(VerificationOutcome));
    expect(sqlEnumValues(sql, 'VerificationJobStatus')).toEqual(Object.values(VerificationJobStatus));
  });

  it('orders the Stage 2B.1 migration after every Stage 1 and Stage 2A migration', () => {
    const dirs = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((entry) => /^\d{14}_/.test(entry))
      .sort();
    for (const dir of dirs) {
      expect(dir).toMatch(/^\d{14}_[a-z0-9_]+$/);
    }
    const newIndex = dirs.indexOf(NEW_MIGRATION_DIR);
    expect(newIndex).toBeGreaterThanOrEqual(0);
    const priorStageMigrations = [
      '20261216145605_foundation',
      '20261216161000_phase2_event_management',
      '20261218064430_organizer_ownership_and_event_access',
      '20261219150448_phase3_stage1_institution_foundation',
      '20261219204500_restrict_membership_history',
      '20261219213000_phase3_stage2a_institution_management',
      '20261219220000_membership_lifecycle_statuses',
      '20261219221000_membership_department_integrity',
    ];
    for (const prior of priorStageMigrations) {
      const priorIndex = dirs.indexOf(prior);
      expect(priorIndex).toBeGreaterThanOrEqual(0);
      expect(priorIndex).toBeLessThan(newIndex);
    }
  });

  it('keeps the migration additive: no drops, no type changes, no edits to existing tables', () => {
    const sql = readMigrationSql();
    expect(sql).not.toMatch(/\bDROP\b/i);
    expect(sql).not.toMatch(/ALTER TYPE/i);
    expect(sql).not.toMatch(/TRUNCATE|DELETE FROM|UPDATE\s+"/i);
    const alteredTables = [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((entry) => entry[1]);
    expect(alteredTables).toHaveLength(8);
    for (const table of alteredTables) {
      expect(NEW_TABLES).toContain(table);
    }
    const createdTables = [...sql.matchAll(/CREATE TABLE "([^"]+)"/g)].map((entry) => entry[1]);
    expect(createdTables.sort()).toEqual([...NEW_TABLES].sort());
    // The only executable statement touching the pre-existing
    // InstitutionMembership table is the new composite unique index (the
    // composite FK target); references from other tables do not count.
    const statements = stripSqlComments(sql);
    const membershipTargeted = [
      ...statements.matchAll(/(?:ALTER TABLE|CREATE TABLE|CREATE (?:UNIQUE )?INDEX) "InstitutionMembership/g),
    ];
    expect(membershipTargeted).toHaveLength(1);
    expect(statements).not.toMatch(/ALTER TABLE "InstitutionMembership"/);
    expect(statements).not.toMatch(/ALTER TABLE "(User|Institution|Department)"/);
  });

  it('enforces at most one open application and one active job per application via partial unique indexes', () => {
    const sql = readMigrationSql();
    expect(sql).toContain('CREATE UNIQUE INDEX "MembershipApplication_open_unique"');
    expect(sql).toContain('ON "MembershipApplication"("userId", "institutionId")');
    const openStatuses = partialIndexStatuses(sql, 'MembershipApplication_open_unique');
    expect(openStatuses.sort()).toEqual([...OPEN_APPLICATION_STATUSES].sort());
    // Terminal statuses must never block a future application.
    for (const terminal of ['APPROVED', 'REJECTED', 'WITHDRAWN']) {
      expect(openStatuses).not.toContain(terminal);
    }

    expect(sql).toContain('CREATE UNIQUE INDEX "VerificationJob_active_unique"');
    expect(sql).toContain('ON "VerificationJob"("applicationId", "attemptKind")');
    const activeStatuses = partialIndexStatuses(sql, 'VerificationJob_active_unique');
    expect(activeStatuses.sort()).toEqual([...ACTIVE_JOB_STATUSES].sort());
  });

  it('adds only restrictive foreign keys for the new aggregate and the composite department binding', () => {
    const sql = readMigrationSql();
    const deleteActions = [...sql.matchAll(/ON DELETE (\w+)/g)].map((entry) => entry[1]);
    expect(deleteActions).toHaveLength(8);
    for (const action of deleteActions) {
      expect(action).toBe('RESTRICT');
    }
    expect(sql).not.toMatch(/ON DELETE (CASCADE|SET NULL|SET DEFAULT)/i);
    expect(sql).toContain(
      'FOREIGN KEY ("departmentId", "institutionId") REFERENCES "Department"("id", "institutionId")',
    );
    // The membership link is composite so the membership must belong to the
    // same user and institution as the application; the single-column
    // membershipId reference no longer exists.
    expect(sql).toContain(
      'FOREIGN KEY ("membershipId", "userId", "institutionId") REFERENCES "InstitutionMembership"("id", "userId", "institutionId") ON DELETE RESTRICT',
    );
    expect(sql).not.toContain('"MembershipApplication_membershipId_fkey"');
  });
});

describeIf('Phase 3 Stage 2B.1 application schema (PostgreSQL)', () => {
  let prisma: PrismaService;
  const userIds: string[] = [];
  const institutionIds: string[] = [];
  const applicationIds: string[] = [];
  const SUFFIX = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  let institutionId: string;
  let otherInstitutionId: string;
  let departmentId: string;
  let otherDepartmentId: string;

  async function createUser(label: string) {
    const user = await prisma.user.create({
      data: {
        email: `stage2b1-${label}-${SUFFIX}@example.edu`,
        passwordHash: 'integration-test-placeholder',
        roles: { create: { role: 'STUDENT' as const } },
        profile: { create: { name: label } },
      },
    });
    userIds.push(user.id);
    return user;
  }

  async function createApplication(userId: string, instId: string, deptId?: string, studentId = 'VF21CS001') {
    const application = await prisma.membershipApplication.create({
      data: {
        userId,
        institutionId: instId,
        ...(deptId ? { departmentId: deptId } : {}),
        studentId,
      },
    });
    applicationIds.push(application.id);
    return application;
  }

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();

    const first = await prisma.institution.create({
      data: {
        code: `B${SUFFIX}`.slice(0, 40).toUpperCase(),
        name: 'Stage 2B.1 Test Institution',
        shortName: 'S2B1',
        institutionType: 'Test institution',
        location: 'Guntur, Andhra Pradesh, India',
      },
    });
    institutionId = first.id;
    institutionIds.push(first.id);

    const second = await prisma.institution.create({
      data: {
        code: `C${SUFFIX}`.slice(0, 40).toUpperCase(),
        name: 'Stage 2B.1 Other Institution',
        shortName: 'S2B2',
        institutionType: 'Test institution',
        location: 'India',
      },
    });
    otherInstitutionId = second.id;
    institutionIds.push(second.id);

    const dept = await prisma.department.create({
      data: { institutionId: first.id, code: `D${SUFFIX}`.slice(0, 40).toUpperCase(), name: 'Computer Science' },
    });
    departmentId = dept.id;
    const otherDept = await prisma.department.create({
      data: { institutionId: second.id, code: `E${SUFFIX}`.slice(0, 40).toUpperCase(), name: 'Electronics' },
    });
    otherDepartmentId = otherDept.id;
  });

  afterAll(async () => {
    if (prisma) {
      if (applicationIds.length) {
        await prisma.verificationJob.deleteMany({ where: { applicationId: { in: applicationIds } } });
        await prisma.verificationAttempt.deleteMany({ where: { applicationId: { in: applicationIds } } });
        await prisma.applicationEvidence.deleteMany({ where: { applicationId: { in: applicationIds } } });
        await prisma.membershipApplication.deleteMany({ where: { id: { in: applicationIds } } });
      }
      if (userIds.length) {
        await prisma.institutionMembership.deleteMany({ where: { userId: { in: userIds } } });
      }
      if (institutionIds.length) {
        await prisma.department.deleteMany({ where: { institutionId: { in: institutionIds } } });
        await prisma.institution.deleteMany({ where: { id: { in: institutionIds } } });
      }
      if (userIds.length) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    }
    await prisma?.$disconnect();
  });

  it('1. creates an application with valid user and institution references', async () => {
    const student = await createUser('valid');
    const application = await createApplication(student.id, institutionId, departmentId);

    expect(application.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(application.status).toBe('SUBMITTED');
    expect(application.submissionCount).toBe(1);
    expect(application.studentId).toBe('VF21CS001');
    expect(application.departmentId).toBe(departmentId);
    expect(application.membershipId).toBeNull();
    expect(application.decidedAt).toBeNull();
    expect(application.decidedById).toBeNull();
    expect(application.submittedAt).toBeInstanceOf(Date);
    expect(application.lastSubmittedAt).toBeInstanceOf(Date);

    const stored = await prisma.membershipApplication.findUnique({ where: { id: application.id } });
    expect(stored).not.toBeNull();
  });

  it('2. rejects a department that belongs to a different institution', async () => {
    const student = await createUser('mismatch');
    const mismatchError = await prisma.membershipApplication
      .create({
        data: {
          userId: student.id,
          institutionId,
          departmentId: otherDepartmentId,
          studentId: 'VF21CS002',
        },
      })
      .catch((error: unknown) => error);
    expect(mismatchError).toMatchObject({ code: 'P2003' });

    const count = await prisma.membershipApplication.count({
      where: { userId: student.id, institutionId },
    });
    expect(count).toBe(0);
  });

  it('3. accepts an application without a department where institution policy permits it', async () => {
    const student = await createUser('nodepartment');
    const application = await createApplication(student.id, institutionId, undefined, 'VF21CS003');
    expect(application.departmentId).toBeNull();
  });

  it('4. prevents multiple simultaneously open applications for one user and institution', async () => {
    const student = await createUser('duplicate');
    const first = await createApplication(student.id, institutionId, departmentId, 'VF21CS004');

    const duplicateError = await prisma.membershipApplication
      .create({
        data: { userId: student.id, institutionId, studentId: 'VF21CS004-B' },
      })
      .catch((error: unknown) => error);
    expect(duplicateError).toMatchObject({ code: 'P2002' });

    const count = await prisma.membershipApplication.count({
      where: { userId: student.id, institutionId },
    });
    expect(count).toBe(1);

    // The rejected duplicate attempt must not have altered the first row.
    const unchanged = await prisma.membershipApplication.findUnique({ where: { id: first.id } });
    expect(unchanged?.studentId).toBe('VF21CS004');
    expect(unchanged?.status).toBe('SUBMITTED');
  });

  it('5. allows a new application after a previous application reached a terminal state', async () => {
    const student = await createUser('reapply');
    const first = await createApplication(student.id, otherInstitutionId, otherDepartmentId, 'VF21CS005');

    const withdrawn = await prisma.membershipApplication.updateMany({
      where: { id: first.id, status: 'SUBMITTED' },
      data: { status: 'WITHDRAWN' },
    });
    expect(withdrawn.count).toBe(1);

    const second = await createApplication(student.id, otherInstitutionId, undefined, 'VF21CS005-B');
    expect(second.id).not.toBe(first.id);
    expect(second.status).toBe('SUBMITTED');

    // History is preserved: the terminal row is untouched.
    const terminal = await prisma.membershipApplication.findUnique({ where: { id: first.id } });
    expect(terminal?.status).toBe('WITHDRAWN');
    expect(terminal?.studentId).toBe('VF21CS005');
  });

  it('6. keeps evidence attached to its application and blocks application deletion while evidence exists', async () => {
    const student = await createUser('evidence');
    const application = await createApplication(student.id, institutionId, departmentId, 'VF21CS006');

    const evidence = await prisma.applicationEvidence.create({
      data: {
        applicationId: application.id,
        storageKey: `ev/${randomUUID()}`,
        contentType: 'image/jpeg',
        sizeBytes: 1024,
        sha256: 'a'.repeat(64),
        evidenceType: 'STUDENT_ID',
      },
    });
    expect(evidence.status).toBe('UPLOADED');
    expect(evidence.deletedAt).toBeNull();
    expect(evidence.uploadedAt).toBeInstanceOf(Date);

    const orphanError = await prisma.applicationEvidence
      .create({
        data: {
          applicationId: randomUUID(),
          storageKey: `ev/${randomUUID()}`,
          contentType: 'image/png',
          sizeBytes: 2048,
          sha256: 'b'.repeat(64),
          evidenceType: 'STUDENT_ID',
        },
      })
      .catch((error: unknown) => error);
    expect(orphanError).toMatchObject({ code: 'P2003' });

    const deleteError = await prisma.membershipApplication
      .delete({ where: { id: application.id } })
      .catch((error: unknown) => error);
    expect(deleteError).toMatchObject({ code: 'P2003' });

    const stillPresent = await prisma.applicationEvidence.count({
      where: { applicationId: application.id },
    });
    expect(stillPresent).toBe(1);
  });

  it('7. preserves every verification attempt instead of overwriting earlier outcomes', async () => {
    const student = await createUser('attempts');
    const application = await createApplication(student.id, institutionId, departmentId, 'VF21CS007');

    const first = await prisma.verificationAttempt.create({
      data: {
        applicationId: application.id,
        sourceKind: 'DOCUMENT_OCR',
        outcome: 'INCONCLUSIVE',
        reasonCodes: ['OCR_QUALITY_LOW'],
        extractedFields: { name: 'TEST STUDENT' },
        attemptNo: 1,
        policyVersion: 'stage2b1-test',
        startedAt: new Date(),
      },
    });
    expect(first.completedAt).toBeNull();

    // Outages are recorded as their own outcome, never as a no-match.
    const second = await prisma.verificationAttempt.create({
      data: {
        applicationId: application.id,
        sourceKind: 'INSTITUTIONAL_API',
        outcome: 'SOURCE_UNAVAILABLE',
        reasonCodes: ['SOURCE_TIMEOUT'],
        sourceRef: 'req-1',
        attemptNo: 2,
        policyVersion: 'stage2b1-test',
        startedAt: new Date(),
        completedAt: new Date(),
      },
    });
    expect(second.outcome).toBe('SOURCE_UNAVAILABLE');

    const deleteError = await prisma.membershipApplication
      .delete({ where: { id: application.id } })
      .catch((error: unknown) => error);
    expect(deleteError).toMatchObject({ code: 'P2003' });

    await prisma.verificationAttempt.create({
      data: {
        applicationId: application.id,
        sourceKind: 'ADMIN_REVIEW',
        outcome: 'MATCH',
        reasonCodes: ['ADMIN_CONFIRMED'],
        attemptNo: 3,
        policyVersion: 'stage2b1-test',
        startedAt: new Date(),
        completedAt: new Date(),
      },
    });

    const attempts = await prisma.verificationAttempt.findMany({
      where: { applicationId: application.id },
      orderBy: { attemptNo: 'asc' },
    });
    expect(attempts).toHaveLength(3);
    expect(attempts[0].outcome).toBe('INCONCLUSIVE');
    expect(attempts[1].outcome).toBe('SOURCE_UNAVAILABLE');
    expect(attempts[2].outcome).toBe('MATCH');
    expect(attempts[0].policyVersion).toBe('stage2b1-test');
  });

  it('8. enforces verification-job uniqueness, defaults and status constraints', async () => {
    const student = await createUser('jobs');
    const application = await createApplication(student.id, institutionId, departmentId, 'VF21CS008');

    const job = await prisma.verificationJob.create({
      data: { applicationId: application.id, attemptKind: 'DOCUMENT_ANALYSIS' },
    });
    expect(job.status).toBe('PENDING');
    expect(job.attempts).toBe(0);
    expect(job.leaseUntil).toBeNull();
    expect(job.runAfter).toBeInstanceOf(Date);

    const duplicateError = await prisma.verificationJob
      .create({ data: { applicationId: application.id, attemptKind: 'DOCUMENT_ANALYSIS' } })
      .catch((error: unknown) => error);
    expect(duplicateError).toMatchObject({ code: 'P2002' });

    // A different job kind is still allowed while the first is active.
    await prisma.verificationJob.create({
      data: { applicationId: application.id, attemptKind: 'INSTITUTIONAL_LOOKUP' },
    });

    const cancelled = await prisma.verificationJob.updateMany({
      where: { id: job.id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    expect(cancelled.count).toBe(1);

    // Once the previous job is terminal, the same kind can be enqueued again.
    await prisma.verificationJob.create({
      data: { applicationId: application.id, attemptKind: 'DOCUMENT_ANALYSIS' },
    });

    const activeOfKind = await prisma.verificationJob.count({
      where: {
        applicationId: application.id,
        attemptKind: 'DOCUMENT_ANALYSIS',
        status: { in: ['PENDING', 'PROCESSING', 'RETRY_WAIT'] },
      },
    });
    expect(activeOfKind).toBe(1);

    // The database, not just the client, rejects unknown job statuses.
    const invalidStatusError = await prisma
      .$executeRaw`
        INSERT INTO "VerificationJob" ("id", "applicationId", "attemptKind", "status")
        VALUES (gen_random_uuid(), ${application.id}::uuid, 'DOCUMENT_ANALYSIS', 'NOT_A_STATUS')
      `
      .catch((error: unknown) => error);
    expect(String(invalidStatusError)).toMatch(/invalid input value for enum "VerificationJobStatus"/);
  });

  it('9. blocks deletion of membership, user and institution history referenced by applications', async () => {
    const student = await createUser('history');
    const application = await createApplication(student.id, institutionId, departmentId, 'VF21CS009');
    const membership = await prisma.institutionMembership.create({
      data: { userId: student.id, institutionId },
    });
    await prisma.membershipApplication.update({
      where: { id: application.id },
      data: { membershipId: membership.id },
    });

    const membershipDeleteError = await prisma.institutionMembership
      .delete({ where: { id: membership.id } })
      .catch((error: unknown) => error);
    expect(membershipDeleteError).toMatchObject({ code: 'P2003' });

    const userDeleteError = await prisma.user
      .delete({ where: { id: student.id } })
      .catch((error: unknown) => error);
    expect(userDeleteError).toMatchObject({ code: 'P2003' });

    const institutionDeleteError = await prisma.institution
      .delete({ where: { id: institutionId } })
      .catch((error: unknown) => error);
    expect(institutionDeleteError).toMatchObject({ code: 'P2003' });

    // The application-to-membership link itself survived every attempt.
    const linked = await prisma.membershipApplication.findUnique({
      where: { id: application.id },
      select: { membershipId: true, status: true },
    });
    expect(linked?.membershipId).toBe(membership.id);
    expect(linked?.status).toBe('SUBMITTED');
  });

  it('10. leaves every existing Stage 2A constraint and membership status intact', async () => {
    const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
      SELECT conname::text AS conname FROM pg_constraint
      WHERE conname IN (
        'InstitutionMembership_state_check',
        'InstitutionMembership_departmentId_institutionId_fkey',
        'InstitutionMembership_userId_fkey',
        'Department_code_canonical_check'
      )
    `;
    expect(constraints.map((row) => row.conname).sort()).toEqual(
      [
        'Department_code_canonical_check',
        'InstitutionMembership_departmentId_institutionId_fkey',
        'InstitutionMembership_state_check',
        'InstitutionMembership_userId_fkey',
      ].sort(),
    );

    const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname::text AS indexname FROM pg_indexes
      WHERE indexname IN (
        'InstitutionMembership_current_unique',
        'MembershipApplication_open_unique',
        'VerificationJob_active_unique'
      )
    `;
    expect(indexes.map((row) => row.indexname).sort()).toEqual(
      [
        'InstitutionMembership_current_unique',
        'MembershipApplication_open_unique',
        'VerificationJob_active_unique',
      ].sort(),
    );

    const membershipStatuses = await prisma.$queryRaw<Array<{ value: string }>>`
      SELECT unnest(enum_range(NULL::"MembershipStatus"))::text AS value
    `;
    expect(membershipStatuses.map((row) => row.value)).toEqual([
      'PENDING',
      'VERIFIED',
      'REJECTED',
      'REVOKED',
      'EXPIRED',
      'SUSPENDED',
      'DEACTIVATED',
    ]);
  });

  it('11. links an application to a membership of its own user and institution', async () => {
    const student = await createUser('link-valid');
    const application = await createApplication(student.id, institutionId, departmentId, 'VF21CS011');
    expect(application.membershipId).toBeNull();

    const membership = await prisma.institutionMembership.create({
      data: { userId: student.id, institutionId },
    });
    const updated = await prisma.membershipApplication.update({
      where: { id: application.id },
      data: { membershipId: membership.id },
    });
    expect(updated.membershipId).toBe(membership.id);

    // The linkage is visible from the membership side as a one-to-one relation.
    const withApplication = await prisma.institutionMembership.findUnique({
      where: { id: membership.id },
      include: { application: true },
    });
    expect(withApplication?.application?.id).toBe(application.id);
    expect(withApplication?.application?.userId).toBe(student.id);
    expect(withApplication?.application?.institutionId).toBe(institutionId);
  });

  it('12. refuses to link an application to another user’s membership', async () => {
    const applicant = await createUser('link-other-user');
    const otherUser = await createUser('link-other-user-owner');
    const application = await createApplication(applicant.id, institutionId, departmentId, 'VF21CS012');
    const otherMembership = await prisma.institutionMembership.create({
      data: { userId: otherUser.id, institutionId },
    });

    const mismatchError = await prisma.membershipApplication
      .update({ where: { id: application.id }, data: { membershipId: otherMembership.id } })
      .catch((error: unknown) => error);
    expect(mismatchError).toMatchObject({ code: 'P2003' });

    const unchanged = await prisma.membershipApplication.findUnique({
      where: { id: application.id },
    });
    expect(unchanged?.membershipId).toBeNull();
  });

  it('13. refuses to link an application to a membership of another institution', async () => {
    const student = await createUser('link-other-institution');
    const application = await createApplication(student.id, institutionId, departmentId, 'VF21CS013');
    const foreignMembership = await prisma.institutionMembership.create({
      data: { userId: student.id, institutionId: otherInstitutionId },
    });

    const mismatchError = await prisma.membershipApplication
      .update({ where: { id: application.id }, data: { membershipId: foreignMembership.id } })
      .catch((error: unknown) => error);
    expect(mismatchError).toMatchObject({ code: 'P2003' });

    const unchanged = await prisma.membershipApplication.findUnique({
      where: { id: application.id },
    });
    expect(unchanged?.membershipId).toBeNull();
  });

  it('14. refuses to link one membership to multiple applications (one-to-one)', async () => {
    const student = await createUser('link-once');
    const membership = await prisma.institutionMembership.create({
      data: { userId: student.id, institutionId },
    });

    const first = await createApplication(student.id, institutionId, departmentId, 'VF21CS014');
    await prisma.membershipApplication.update({
      where: { id: first.id },
      data: { membershipId: membership.id },
    });

    // Terminalize the first application so a second open one is permitted by
    // the open-application partial unique index; only one-to-one blocks the
    // shared link below.
    const terminalized = await prisma.membershipApplication.updateMany({
      where: { id: first.id, status: 'SUBMITTED' },
      data: { status: 'REJECTED' },
    });
    expect(terminalized.count).toBe(1);

    const second = await createApplication(student.id, institutionId, departmentId, 'VF21CS014-B');
    const duplicateLinkError = await prisma.membershipApplication
      .update({ where: { id: second.id }, data: { membershipId: membership.id } })
      .catch((error: unknown) => error);
    expect(duplicateLinkError).toMatchObject({ code: 'P2002' });

    const holders = await prisma.membershipApplication.findMany({
      where: { membershipId: membership.id },
      select: { id: true },
    });
    expect(holders.map((row) => row.id)).toEqual([first.id]);
    const unlinked = await prisma.membershipApplication.findUnique({ where: { id: second.id } });
    expect(unlinked?.membershipId).toBeNull();
  });

  it('15. keeps unlinked applications valid, including several NULL links at once', async () => {
    const student = await createUser('link-null');
    const first = await createApplication(student.id, institutionId, departmentId, 'VF21CS015');
    expect(first.membershipId).toBeNull();

    const withdrawn = await prisma.membershipApplication.updateMany({
      where: { id: first.id, status: 'SUBMITTED' },
      data: { status: 'WITHDRAWN' },
    });
    expect(withdrawn.count).toBe(1);

    const second = await createApplication(student.id, institutionId, departmentId, 'VF21CS015-B');
    expect(second.membershipId).toBeNull();

    // Multiple unlinked (NULL membershipId) rows coexist for the same user.
    const unlinkedCount = await prisma.membershipApplication.count({
      where: { userId: student.id, membershipId: null },
    });
    expect(unlinkedCount).toBe(2);
  });
});
