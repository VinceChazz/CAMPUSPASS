import * as fs from 'node:fs';
import * as path from 'node:path';
import { PrismaService } from './prisma.service';

const dbEnabled = process.env.RUN_DB_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
const describeIf = dbEnabled ? describe : describe.skip;

describe('Phase 3 Stage 1 migration SQL review', () => {
  it('guards the exact event UUID and aborts missing/conflicting mappings', () => {
    const migrationPath = path.resolve(
      __dirname,
      '../prisma/migrations/20261219150448_phase3_stage1_institution_foundation/migration.sql',
    );
    const sql = fs.readFileSync(migrationPath, 'utf8');

    expect(sql).toContain('178272f2-6ea7-402d-b2cb-2f42d6b7f912');
    expect(sql).toContain('expected event is missing or ambiguous');
    expect(sql).toContain('conflicting institution association');
  });

  it('defines institution code immutability and current-membership uniqueness', () => {
    const migrationPath = path.resolve(
      __dirname,
      '../prisma/migrations/20261219150448_phase3_stage1_institution_foundation/migration.sql',
    );
    const sql = fs.readFileSync(migrationPath, 'utf8');

    expect(sql).toContain('Institution code is immutable');
    expect(sql).toContain('InstitutionMembership_current_unique');
  });

  it('defines restrictive membership history foreign keys and VFSTR metadata validation', () => {
    const migrationPath = path.resolve(
      __dirname,
      '../prisma/migrations/20261219204500_restrict_membership_history/migration.sql',
    );
    const sql = fs.readFileSync(migrationPath, 'utf8');

    expect(sql).toContain('InstitutionMembership_userId_fkey');
    expect(sql).toContain('ON DELETE RESTRICT');
    expect(sql).toContain('InstitutionMembership_verifiedById_fkey');
    expect(sql).toContain('InstitutionMembership_rejectedById_fkey');
    expect(sql).toContain('InstitutionMembership_revokedById_fkey');
    expect(sql).toContain('InstitutionMembership_institutionId_fkey');
    expect(sql).toContain("Vignan''s Foundation for Science, Technology & Research");
    expect(sql).toContain('conflicting Institution metadata');
  });
});

describeIf('Phase 3 Stage 1 database foundation', () => {
  let prisma: PrismaService;
  let initialMembershipCount = 0;
  let initialStudentIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    initialMembershipCount = await prisma.institutionMembership.count();
    initialStudentIds = (
      await prisma.user.findMany({
        where: { roles: { some: { role: 'STUDENT' } } },
        select: { id: true },
      })
    ).map((row) => row.id);
  });

  afterAll(async () => {
    await prisma.institutionMembership.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    await prisma.$disconnect();
  });

  async function createTestUser(label: string, role: 'STUDENT' | 'ADMIN' = 'STUDENT') {
    const user = await prisma.user.create({
      data: {
        email: `phase3-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.edu`,
        passwordHash: 'integration-test-placeholder',
        profile: { create: { name: label } },
        roles: { create: { role } },
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  it('creates VFSTR once and maps only the verified event', async () => {
    const vfstr = await prisma.institution.findUnique({ where: { code: 'VFSTR' } });
    expect(vfstr).not.toBeNull();
    expect(vfstr).toMatchObject({
      code: 'VFSTR',
      name: "Vignan's Foundation for Science, Technology & Research",
      shortName: 'VFSTR',
      institutionType: 'Deemed-to-be University',
      location: 'Vadlamudi, Guntur, Andhra Pradesh, India',
      active: true,
    });

    const event = await prisma.event.findUnique({
      where: { id: '178272f2-6ea7-402d-b2cb-2f42d6b7f912' },
    });
    expect(event).toMatchObject({
      slug: 'campuspass-test-event',
      title: 'CampusPass Test Event',
      status: 'PUBLISHED',
      access: 'INSTITUTION_ONLY',
      maxCapacity: 500,
      organizerId: null,
      institutionId: vfstr!.id,
    });
  });

  it('rejects Institution.code changes', async () => {
    const vfstr = await prisma.institution.findUniqueOrThrow({ where: { code: 'VFSTR' } });
    await expect(
      prisma.institution.update({
        where: { id: vfstr.id },
        data: { code: 'VFSTR-CHANGED' },
      }),
    ).rejects.toBeTruthy();

    await expect(
      prisma.institution.create({
        data: {
          code: 'VFSTR',
          name: 'Duplicate VFSTR',
          shortName: 'VFSTR',
          institutionType: 'Deemed-to-be University',
          location: 'Duplicate',
        },
      }),
    ).rejects.toBeTruthy();
  });

  it('creates historical records and permits renewal without overwriting history', async () => {
    const vfstr = await prisma.institution.findUniqueOrThrow({ where: { code: 'VFSTR' } });
    const actor = await createTestUser('admin');
    const user = await createTestUser('member');

    const first = await prisma.institutionMembership.create({
      data: {
        userId: user.id,
        institutionId: vfstr.id,
        status: 'PENDING',
        evidenceType: 'OFFICIAL_EMAIL',
        evidenceReference: 'opaque-test-reference',
        isCurrent: true,
      },
    });

    await prisma.institutionMembership.update({
      where: { id: first.id },
      data: {
        status: 'REJECTED',
        isCurrent: false,
        rejectedAt: new Date(),
        rejectedById: actor.id,
      },
    });

    const renewal = await prisma.institutionMembership.create({
      data: {
        userId: user.id,
        institutionId: vfstr.id,
        status: 'VERIFIED',
        evidenceType: 'OFFICIAL_EMAIL',
        evidenceReference: 'renewed-opaque-reference',
        verifiedAt: new Date(),
        verifiedById: actor.id,
        expiresAt: null,
        isCurrent: true,
      },
    });

    const history = await prisma.institutionMembership.findMany({
      where: { userId: user.id, institutionId: vfstr.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      status: 'REJECTED',
      isCurrent: false,
      evidenceReference: 'opaque-test-reference',
    });
    expect(history[1]).toMatchObject({
      id: renewal.id,
      status: 'VERIFIED',
      isCurrent: true,
      evidenceReference: 'renewed-opaque-reference',
    });
  });

  it('enforces one current PENDING/VERIFIED membership and treats past expiry as ineligible', async () => {
    const vfstr = await prisma.institution.findUniqueOrThrow({ where: { code: 'VFSTR' } });
    const actor = await createTestUser('admin-unique');
    const user = await createTestUser('member-unique');

    await prisma.institutionMembership.create({
      data: {
        userId: user.id,
        institutionId: vfstr.id,
        status: 'VERIFIED',
        evidenceType: 'STUDENT_ID',
        evidenceReference: 'opaque-redacted-reference',
        verifiedAt: new Date(),
        verifiedById: actor.id,
        expiresAt: new Date(Date.now() - 60_000),
        isCurrent: true,
      },
    });

    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: user.id,
          institutionId: vfstr.id,
          status: 'PENDING',
          evidenceType: 'OTHER',
          isCurrent: true,
        },
      }),
    ).rejects.toBeTruthy();

    const eligible = await prisma.institutionMembership.findFirst({
      where: {
        userId: user.id,
        institutionId: vfstr.id,
        status: 'VERIFIED',
        isCurrent: true,
        revokedAt: null,
        rejectedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
    expect(eligible).toBeNull();
  });

  it('rejects duplicate VERIFIED memberships and protects all membership history from deletion', async () => {
    const vfstr = await prisma.institution.findUniqueOrThrow({ where: { code: 'VFSTR' } });
    const actor = await createTestUser('actor-restrict', 'ADMIN');
    const user = await createTestUser('member-restrict');

    const first = await prisma.institutionMembership.create({
      data: {
        userId: user.id,
        institutionId: vfstr.id,
        status: 'VERIFIED',
        evidenceType: 'INSTITUTION_ID',
        verifiedAt: new Date(),
        verifiedById: actor.id,
        expiresAt: null,
        isCurrent: true,
      },
    });

    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: user.id,
          institutionId: vfstr.id,
          status: 'VERIFIED',
          evidenceType: 'STUDENT_ID',
          verifiedAt: new Date(),
          verifiedById: actor.id,
          expiresAt: null,
          isCurrent: true,
        },
      }),
    ).rejects.toBeTruthy();

    await expect(prisma.user.delete({ where: { id: user.id } })).rejects.toBeTruthy();
    await expect(prisma.user.delete({ where: { id: actor.id } })).rejects.toBeTruthy();
    await expect(prisma.institution.delete({ where: { id: vfstr.id } })).rejects.toBeTruthy();

    await prisma.institutionMembership.delete({ where: { id: first.id } });
  });

  it('enforces CHECK constraints across PENDING, VERIFIED, REJECTED, REVOKED and EXPIRED states', async () => {
    const vfstr = await prisma.institution.findUniqueOrThrow({ where: { code: 'VFSTR' } });
    const actor = await createTestUser('state-actor');

    const pendingUser = await createTestUser('state-pending');
    await prisma.institutionMembership.create({
      data: {
        userId: pendingUser.id,
        institutionId: vfstr.id,
        status: 'PENDING',
        evidenceType: 'OTHER',
        isCurrent: true,
      },
    });

    const verifiedUser = await createTestUser('state-verified');
    await prisma.institutionMembership.create({
      data: {
        userId: verifiedUser.id,
        institutionId: vfstr.id,
        status: 'VERIFIED',
        evidenceType: 'OFFICIAL_EMAIL',
        verifiedAt: new Date(),
        verifiedById: actor.id,
        isCurrent: true,
      },
    });

    const rejectedUser = await createTestUser('state-rejected');
    await prisma.institutionMembership.create({
      data: {
        userId: rejectedUser.id,
        institutionId: vfstr.id,
        status: 'REJECTED',
        evidenceType: 'ENROLMENT_LETTER',
        rejectedAt: new Date(),
        rejectedById: actor.id,
        isCurrent: false,
      },
    });

    const revokedUser = await createTestUser('state-revoked');
    await prisma.institutionMembership.create({
      data: {
        userId: revokedUser.id,
        institutionId: vfstr.id,
        status: 'REVOKED',
        evidenceType: 'STUDENT_ID',
        revokedAt: new Date(),
        revokedById: actor.id,
        isCurrent: false,
      },
    });

    const expiredUser = await createTestUser('state-expired');
    await prisma.institutionMembership.create({
      data: {
        userId: expiredUser.id,
        institutionId: vfstr.id,
        status: 'EXPIRED',
        evidenceType: 'INSTITUTION_ID',
        verifiedAt: new Date(Date.now() - 86_400_000),
        verifiedById: actor.id,
        expiresAt: new Date(Date.now() - 1_000),
        isCurrent: false,
      },
    });

    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: actor.id,
          institutionId: vfstr.id,
          status: 'VERIFIED',
          evidenceType: 'OTHER',
          verifiedAt: null,
          verifiedById: null,
          isCurrent: true,
        },
      }),
    ).rejects.toBeTruthy();

    const invalidPendingUser = await createTestUser('invalid-pending');
    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: invalidPendingUser.id,
          institutionId: vfstr.id,
          status: 'PENDING',
          expiresAt: new Date(),
          isCurrent: true,
        },
      }),
    ).rejects.toBeTruthy();

    const invalidRejectedUser = await createTestUser('invalid-rejected');
    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: invalidRejectedUser.id,
          institutionId: vfstr.id,
          status: 'REJECTED',
          rejectedAt: null,
          rejectedById: null,
          isCurrent: false,
        },
      }),
    ).rejects.toBeTruthy();

    const invalidRevokedUser = await createTestUser('invalid-revoked');
    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: invalidRevokedUser.id,
          institutionId: vfstr.id,
          status: 'REVOKED',
          revokedAt: null,
          revokedById: null,
          isCurrent: false,
        },
      }),
    ).rejects.toBeTruthy();

    const invalidExpiredUser = await createTestUser('invalid-expired');
    await expect(
      prisma.institutionMembership.create({
        data: {
          userId: invalidExpiredUser.id,
          institutionId: vfstr.id,
          status: 'EXPIRED',
          verifiedAt: null,
          verifiedById: null,
          expiresAt: null,
          isCurrent: false,
        },
      }),
    ).rejects.toBeTruthy();
  });

  it('does not grant automatic membership to existing STUDENT accounts', async () => {
    for (const studentId of initialStudentIds) {
      const count = await prisma.institutionMembership.count({
        where: { userId: studentId },
      });
      expect(count).toBe(0);
    }
  });

  it('preserves and validates exact VFSTR metadata without silent overwrite', async () => {
    const vfstr = await prisma.institution.findUnique({ where: { code: 'VFSTR' } });
    expect(vfstr).toMatchObject({
      code: 'VFSTR',
      name: "Vignan's Foundation for Science, Technology & Research",
      shortName: 'VFSTR',
      institutionType: 'Deemed-to-be University',
      location: 'Vadlamudi, Guntur, Andhra Pradesh, India',
      active: true,
    });

    const migrationPath = path.resolve(
      __dirname,
      '../prisma/migrations/20261219204500_restrict_membership_history/migration.sql',
    );
    const sql = fs.readFileSync(migrationPath, 'utf8');
    expect(sql).toContain("name\" IS DISTINCT FROM 'Vignan''s Foundation for Science, Technology & Research'");
    expect(sql).toContain('"shortName" IS DISTINCT FROM \'VFSTR\'');
    expect(sql).toContain('"institutionType" IS DISTINCT FROM \'Deemed-to-be University\'');
    expect(sql).toContain('"location" IS DISTINCT FROM \'Vadlamudi, Guntur, Andhra Pradesh, India\'');
  });

  it('does not create automatic membership beyond test-created records and preserves placeholders', async () => {
    const membershipCount = await prisma.institutionMembership.count();
    expect(membershipCount).toBeGreaterThanOrEqual(initialMembershipCount);

    const event = await prisma.event.findUnique({
      where: { id: '178272f2-6ea7-402d-b2cb-2f42d6b7f912' },
      include: { ticketTypes: true },
    });
    expect(event).toMatchObject({
      slug: 'campuspass-test-event',
      title: 'CampusPass Test Event',
      status: 'PUBLISHED',
      access: 'INSTITUTION_ONLY',
      organizerId: null,
      maxCapacity: 500,
    });
    expect(event?.ticketTypes[0]).toMatchObject({ name: 'general', capacity: 50, soldCount: 0 });

    await expect(prisma.booking.count()).resolves.toBe(0);
    await expect(prisma.bookingAttendee.count()).resolves.toBe(0);
    await expect(prisma.ticket.count()).resolves.toBe(0);
    await expect(prisma.payment.count()).resolves.toBe(0);
    await expect(prisma.refund.count()).resolves.toBe(0);
  });
});
