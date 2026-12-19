import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { PrismaService } from './prisma.service';
import { MembershipEligibilityService } from './admin/membership-eligibility.service';

/** Opt-in integration tests: RUN_DB_INTEGRATION=1 and the Stage 2A migration already applied. */
const enabled = process.env.RUN_DB_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
const describeIf = enabled ? describe : describe.skip;
const PASSWORD = 'Stage2AIntegrationPass1!';
const SUFFIX = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function normalizeStage2aEmailLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'test-user';
}

async function buildApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
  configureApp(app);
  await app.init();
  return app;
}

describeIf('Phase 3 Stage 2A administration API (PostgreSQL)', () => {
  let app: NestExpressApplication;
  let http: any;
  let prisma: PrismaService;
  let eligibility: MembershipEligibilityService;
  let institutionId: string;
  let otherInstitutionId: string;
  let departmentId: string;
  let otherDepartmentId: string;
  let adminId: string;
  let studentId: string;
  let studentToken: string;
  let adminToken: string;
  const membershipIds: string[] = [];
  const userIds: string[] = [];

  async function createUser(role: 'ADMIN' | 'STUDENT', label: string) {
    const emailLabel = normalizeStage2aEmailLabel(label);
    const user = await prisma.user.create({
      data: {
        email: `stage2a-${emailLabel}-${SUFFIX}@example.edu`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        roles: { create: { role } },
        profile: { create: { name: label } },
      },
    });
    userIds.push(user.id);
    return user;
  }

  async function login(email: string) {
    const response = await request(http)
      .post('/auth/mobile/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    return response.body.accessToken as string;
  }

  beforeAll(async () => {
    app = await buildApp();
    http = app.getHttpServer();
    prisma = app.get(PrismaService);
    eligibility = app.get(MembershipEligibilityService);

    const first = await prisma.institution.create({
      data: {
        code: `T${SUFFIX}`.slice(0, 40).toUpperCase(),
        name: 'Stage 2A Test Institution',
        shortName: 'S2A',
        institutionType: 'Test institution',
        location: 'Guntur, Andhra Pradesh, India',
      },
    });
    institutionId = first.id;
    const second = await prisma.institution.create({
      data: {
        code: `U${SUFFIX}`.slice(0, 40).toUpperCase(),
        name: 'Stage 2A Other Institution',
        shortName: 'S2B',
        institutionType: 'Test institution',
        location: 'India',
      },
    });
    otherInstitutionId = second.id;
    const admin = await createUser('ADMIN', 'Stage 2A Admin');
    const student = await createUser('STUDENT', 'Stage 2A Student');
    adminId = admin.id;
    studentId = student.id;
    adminToken = await login(admin.email);
    studentToken = await login(student.email);
  });

  afterAll(async () => {
    if (prisma) {
      const ids = [...membershipIds, departmentId, otherDepartmentId, institutionId, otherInstitutionId].filter(Boolean);
      await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { entityId: { in: ids } }] } });
      if (membershipIds.length) await prisma.institutionMembership.deleteMany({ where: { id: { in: membershipIds } } });
      const deptIds = [departmentId, otherDepartmentId].filter(Boolean);
      if (deptIds.length) await prisma.department.deleteMany({ where: { id: { in: deptIds } } });
      const instIds = [institutionId, otherInstitutionId].filter(Boolean);
      if (instIds.length) await prisma.institution.deleteMany({ where: { id: { in: instIds } } });
      if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  });

  it('requires ADMIN and administers institution records without changing immutable codes', async () => {
    await request(http).get('/admin/institutions').expect(401);
    await request(http).get('/admin/institutions').set('Authorization', `Bearer ${studentToken}`).expect(403);
    const list = await request(http).get('/admin/institutions?page=1&pageSize=10')
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(list.body.items.some((row: any) => row.id === institutionId)).toBe(true);

    const detail = await request(http).get(`/admin/institutions/${institutionId}`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(detail.body.institution.code).toMatch(/^T/);
    await request(http).patch(`/admin/institutions/${institutionId}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ name: 'Updated Stage 2A Institution' }).expect(200);
    await request(http).patch(`/admin/institutions/${institutionId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(http).patch(`/admin/institutions/${institutionId}/activate`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(http).patch(`/admin/institutions/${institutionId}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ code: 'MUTATED' }).expect(400);
    const log = await prisma.auditLog.findFirst({
      where: { actorId: adminId, entityType: 'Institution', entityId: institutionId, action: 'INSTITUTION_UPDATE' },
    });
    expect(log).not.toBeNull();
  });

  it('manages institution-scoped departments, validates identifiers, and blocks cross-institution access', async () => {
    const created = await request(http).post(`/admin/institutions/${institutionId}/departments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'cse', name: 'Computer Science', description: 'CSE department' }).expect(201);
    departmentId = created.body.department.id;
    expect(created.body.department.code).toBe('CSE');

    await request(http).post(`/admin/institutions/${institutionId}/departments`)
      .set('Authorization', `Bearer ${adminToken}`).send({ code: 'cSe', name: 'Duplicate' }).expect(409);
    await request(http).post(`/admin/institutions/${institutionId}/departments`)
      .set('Authorization', `Bearer ${adminToken}`).send({ code: 'bad code!', name: 'Invalid code' }).expect(400);

    // Exercise the database constraint directly, bypassing API uppercase normalization.
    await expect(prisma.department.create({
      data: { institutionId, code: 'cse', name: 'Lowercase database write' },
    })).rejects.toBeTruthy();
    await expect(prisma.department.create({
      data: { institutionId, code: 'CSE', name: 'Duplicate database write' },
    })).rejects.toBeTruthy();

    const other = await request(http).post(`/admin/institutions/${otherInstitutionId}/departments`)
      .set('Authorization', `Bearer ${adminToken}`).send({ code: 'CSE', name: 'Other CSE' }).expect(201);
    otherDepartmentId = other.body.department.id;

    // Database-level composite FK must reject a valid department UUID paired with
    // a different membership institution, even when bypassing the API service.
    let mismatchError: unknown;
    let mismatchedMembership: { id: string } | null = null;
    try {
      mismatchedMembership = await prisma.institutionMembership.create({
        data: {
          userId: studentId,
          institutionId,
          departmentId: otherDepartmentId,
          status: 'PENDING',
          isCurrent: true,
        },
        select: { id: true },
      });
    } catch (error) {
      mismatchError = error;
    }
    if (mismatchedMembership) membershipIds.push(mismatchedMembership.id);
    expect(mismatchedMembership).toBeNull();
    expect(mismatchError).toMatchObject({ code: 'P2003' });

    const list = await request(http).get(`/admin/institutions/${institutionId}/departments`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(list.body.items.map((item: any) => item.id)).toContain(departmentId);
    expect(list.body.items.map((item: any) => item.id)).not.toContain(otherDepartmentId);

    await request(http).get(`/admin/institutions/${institutionId}/departments/${otherDepartmentId}`)
      .set('Authorization', `Bearer ${adminToken}`).expect(404);
    await request(http).patch(`/admin/institutions/${institutionId}/departments/${departmentId}`)
      .set('Authorization', `Bearer ${adminToken}`).send({ name: 'CSE Updated' }).expect(200);
    await request(http).patch(`/admin/institutions/${institutionId}/departments/${departmentId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    await request(http).patch(`/admin/institutions/${institutionId}/departments/${departmentId}/activate`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
  });

  it('creates, filters, approves, rejects, suspends and deactivates memberships while preserving decision history', async () => {
    const mismatch = await request(http).post('/admin/memberships')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: studentId, institutionId, departmentId: otherDepartmentId }).expect(404);
    expect(mismatch.body.message).toBe('Department not found in this institution');

    const created = await request(http).post('/admin/memberships')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        userId: studentId,
        institutionId,
        departmentId,
        evidenceType: 'STUDENT_ID',
        evidenceReference: 'secret-ref-for-test',
        evidenceNote: 'private evidence note',
      }).expect(201);
    const membershipId = created.body.membership.id;
    membershipIds.push(membershipId);
    expect(created.body.membership).not.toHaveProperty('evidenceReference');
    expect(created.body.membership).not.toHaveProperty('evidenceNote');

    await request(http).post('/admin/memberships')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: studentId, institutionId, evidenceType: 'OTHER' }).expect(409);
    const filtered = await request(http).get(`/admin/memberships?institutionId=${institutionId}&departmentId=${departmentId}&status=PENDING`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(filtered.body.items.map((item: any) => item.id)).toContain(membershipId);

    await request(http).get(`/admin/memberships/${membershipId}/not-a-route`)
      .set('Authorization', `Bearer ${adminToken}`).expect(404);
    await request(http).get(`/admin/memberships/${membershipId}`)
      .set('Authorization', `Bearer ${studentToken}`).expect(403);

    const approved = await request(http).patch(`/admin/memberships/${membershipId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`).send({ reason: 'Evidence checked' }).expect(200);
    expect(approved.body.membership).toMatchObject({ status: 'VERIFIED', verifiedById: adminId });
    expect(await eligibility.hasActiveVerifiedMembership(studentId, institutionId)).toBe(true);

    const suspended = await request(http).patch(`/admin/memberships/${membershipId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`).send({ reason: 'Temporary verification review' }).expect(200);
    expect(suspended.body.membership).toMatchObject({ status: 'SUSPENDED', revokedById: adminId, isCurrent: false });
    expect(await eligibility.hasActiveVerifiedMembership(studentId, institutionId)).toBe(false);

    const renewed = await request(http).post('/admin/memberships')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: studentId, institutionId, evidenceType: 'STUDENT_ID' }).expect(201);
    const renewedId = renewed.body.membership.id;
    membershipIds.push(renewedId);
    await request(http).patch(`/admin/memberships/${renewedId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`).send({ reason: 'Renewed evidence checked' }).expect(200);
    expect(await eligibility.hasActiveVerifiedMembership(studentId, institutionId)).toBe(true);
    const deactivated = await request(http).patch(`/admin/memberships/${renewedId}/deactivate`)
      .set('Authorization', `Bearer ${adminToken}`).send({ reason: 'Membership ended' }).expect(200);
    expect(deactivated.body.membership).toMatchObject({ status: 'DEACTIVATED', revokedById: adminId, isCurrent: false });
    expect(await eligibility.hasActiveVerifiedMembership(studentId, institutionId)).toBe(false);

    const rejected = await request(http).post('/admin/memberships')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: studentId, institutionId, evidenceType: 'OFFICIAL_EMAIL' }).expect(201);
    const rejectedId = rejected.body.membership.id;
    membershipIds.push(rejectedId);
    const rejection = await request(http).patch(`/admin/memberships/${rejectedId}/reject`)
      .set('Authorization', `Bearer ${adminToken}`).send({ reason: 'The submitted document was not readable.' }).expect(200);
    expect(rejection.body.membership).toMatchObject({ status: 'REJECTED', rejectedById: adminId, isCurrent: false });
    const history = await request(http).get(`/admin/memberships/${membershipId}`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(history.body.decisionHistory.map((entry: any) => entry.action)).toEqual(
      expect.arrayContaining(['MEMBERSHIP_CREATE', 'MEMBERSHIP_APPROVE', 'MEMBERSHIP_SUSPEND']),
    );
    expect(JSON.stringify(history.body)).not.toContain('secret-ref-for-test');
    expect(history.body.decisionHistory.some((entry: any) => entry.metadata?.reason === 'Temporary verification review')).toBe(true);
    expect(history.body.decisionHistory.every((entry: any) => entry.actorId === adminId)).toBe(true);
    expect(history.body.decisionHistory.every((entry: any) => Number.isFinite(Date.parse(entry.createdAt)))).toBe(true);

    const deactivationHistory = await request(http).get(`/admin/memberships/${renewedId}`)
      .set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(deactivationHistory.body.decisionHistory.map((entry: any) => entry.action)).toEqual(
      expect.arrayContaining(['MEMBERSHIP_APPROVE', 'MEMBERSHIP_DEACTIVATE']),
    );
    expect(deactivationHistory.body.decisionHistory.some((entry: any) =>
      entry.actorId === adminId && entry.metadata?.reason === 'Membership ended',
    )).toBe(true);
  });
});
