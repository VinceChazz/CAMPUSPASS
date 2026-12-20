import { randomUUID } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { MembershipVerificationService } from './verification/membership-verification.service';
import { OcrService } from './verification/ocr.service';
import { SyntheticInstitutionProvider } from './verification/providers';
import { decryptStudentIdentifier } from './verification/sensitive-fields';

/**
 * PostgreSQL integration coverage for the Stage 2B verification-job
 * resubmission race. Opt-in only; must run against a disposable database.
 */
const dbEnabled = process.env.RUN_DB_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
const describeIf = dbEnabled ? describe : describe.skip;
const SUFFIX = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const ACTIVE = ['PENDING', 'PROCESSING', 'RETRY_WAIT'] as const;

process.env.STUDENT_ID_ENCRYPTION_KEY ||= Buffer.alloc(32, 11).toString('base64url');

function file(studentId: string) {
  return {
    buffer: Buffer.from(`evidence-${studentId}`),
    mimetype: 'image/png',
    originalname: 'card.png',
    size: studentId.length,
  } as Express.Multer.File;
}

describeIf('Stage 2B verification-job resubmission race (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: MembershipVerificationService;
  const userIds: string[] = [];
  const applicationIds: string[] = [];
  let institutionId: string;

  async function seed(status: string, jobStatus: string | null) {
    const user = await prisma.user.create({
      data: {
        email: `resubmit-${status.toLowerCase()}-${SUFFIX}-${randomUUID()}@example.edu`,
        passwordHash: 'integration-test-placeholder',
        roles: { create: { role: 'STUDENT' as const } },
        profile: { create: { name: 'Race Student' } },
      },
    });
    userIds.push(user.id);
    const app = await prisma.membershipApplication.create({
      data: {
        userId: user.id,
        institutionId,
        studentId: `SEED-${randomUUID()}`,
        status: status as any,
        submissionCount: 1,
      },
    });
    applicationIds.push(app.id);
    if (jobStatus) {
      await prisma.verificationJob.create({
        data: { applicationId: app.id, attemptKind: 'IDENTITY_AND_MEMBERSHIP', status: jobStatus as any },
      });
    }
    await prisma.verificationAttempt.create({
      data: {
        applicationId: app.id,
        sourceKind: 'ADMIN_REVIEW',
        outcome: 'INCONCLUSIVE',
        reasonCodes: ['OTHER_DOCUMENTATION_REQUIRED'],
        attemptNo: 1,
        policyVersion: 'manual-review-v1',
        startedAt: new Date(),
        completedAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: 'MEMBERSHIP_APPLICATION_NEEDS_RESUBMISSION',
        entityType: 'MembershipApplication',
        entityId: app.id,
      },
    });
    return { user, app };
  }

  async function snapshot(appId: string, userId: string) {
    const [application, jobs, attempts, evidence, audit, notifications] = await Promise.all([
      prisma.membershipApplication.findUnique({ where: { id: appId } }),
      prisma.verificationJob.findMany({ where: { applicationId: appId }, orderBy: { createdAt: 'asc' } }),
      prisma.verificationAttempt.findMany({ where: { applicationId: appId }, orderBy: { attemptNo: 'asc' } }),
      prisma.applicationEvidence.findMany({ where: { applicationId: appId }, orderBy: { uploadedAt: 'asc' } }),
      prisma.auditLog.findMany({ where: { entityType: 'MembershipApplication', entityId: appId } }),
      prisma.notification.findMany({ where: { userId, title: 'Resubmission received' }, orderBy: { createdAt: 'asc' } }),
    ]);
    return { application, jobs, attempts, evidence, audit, notifications };
  }

  function expectSingleActiveJob(jobs: Array<{ status: string; attemptKind: string }>) {
    expect(jobs.filter((job) => (ACTIVE as readonly string[]).includes(job.status))).toHaveLength(1);
    expect(jobs.filter((job) => job.attemptKind === 'IDENTITY_AND_MEMBERSHIP' && (ACTIVE as readonly string[]).includes(job.status))).toHaveLength(1);
  }

  beforeAll(async () => {
    const databaseName = new URL(process.env.DATABASE_URL!).pathname.replace(/^\/+/, '');
    if (!databaseName.startsWith('campuspass_fresh_')) {
      throw new Error(`Refusing integration tests: database ${databaseName} is not disposable (campuspass_fresh_*)`);
    }
    prisma = new PrismaService();
    await prisma.$connect();
    const institution = await prisma.institution.create({
      data: {
        code: `R${SUFFIX}`.slice(0, 40).toUpperCase(),
        name: 'Resubmission Race Institution',
        shortName: 'RACE',
        institutionType: 'Test institution',
        location: 'India',
      },
    });
    institutionId = institution.id;
    const storage = {
      put: jest.fn(async (upload: Express.Multer.File) => ({
        key: `ev/${randomUUID()}`,
        contentType: upload.mimetype,
        sizeBytes: upload.size,
        sha256: 'a'.repeat(64),
      })),
      remove: jest.fn(async () => undefined),
      get: jest.fn(),
    };
    service = new MembershipVerificationService(prisma, storage as any, new OcrService(), new SyntheticInstitutionProvider());
  });

  afterAll(async () => {
    if (!prisma) return;
    if (applicationIds.length) {
      await prisma.verificationJob.deleteMany({ where: { applicationId: { in: applicationIds } } });
      await prisma.verificationAttempt.deleteMany({ where: { applicationId: { in: applicationIds } } });
      await prisma.applicationEvidence.deleteMany({ where: { applicationId: { in: applicationIds } } });
      await prisma.membershipApplication.deleteMany({ where: { id: { in: applicationIds } } });
    }
    if (userIds.length) {
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (institutionId) await prisma.institution.delete({ where: { id: institutionId } });
    await prisma.$disconnect();
  });

  it('reuses an existing PENDING job without creating a duplicate', async () => {
    const { app } = await seed('NEEDS_RESUBMISSION', 'PENDING');
    const result = await service.resubmit(app.userId, app.id, { studentId: 'STU-PENDING-1', evidenceType: 'STUDENT_ID' as any }, file('STU-PENDING-1'));
    const snap = await snapshot(app.id, app.userId);

    expect(result.application.status).toBe('SUBMITTED');
    expect(snap.application?.status).toBe('SUBMITTED');
    expect(snap.application?.submissionCount).toBe(2);
    expect(decryptStudentIdentifier(snap.application!.studentId)).toBe('STU-PENDING-1');
    expect(snap.jobs).toHaveLength(1);
    expect(snap.jobs[0].status).toBe('PENDING');
    expectSingleActiveJob(snap.jobs);
    expect(snap.attempts).toHaveLength(1);
    expect(snap.evidence).toHaveLength(1);
    expect(snap.audit.map((row) => row.action)).toContain('MEMBERSHIP_APPLICATION_NEEDS_RESUBMISSION');
    expect(snap.audit.map((row) => row.action)).toContain('MEMBERSHIP_APPLICATION_RESUBMITTED');
    expect(snap.notifications).toHaveLength(1);
  });

  it('keeps an existing PROCESSING job and does not enqueue a duplicate', async () => {
    const { app } = await seed('NEEDS_RESUBMISSION', 'PROCESSING');
    const before = await snapshot(app.id, app.userId);
    const result = await service.resubmit(app.userId, app.id, { studentId: 'STU-PROCESSING-1', evidenceType: 'STUDENT_ID' as any }, file('STU-PROCESSING-1'));
    const snap = await snapshot(app.id, app.userId);

    expect(result.application.status).toBe('SUBMITTED');
    expect(snap.application?.status).toBe('SUBMITTED');
    expect(snap.jobs).toHaveLength(1);
    expect(snap.jobs[0].id).toBe(before.jobs[0].id);
    expect(snap.jobs[0].status).toBe('PROCESSING');
    expectSingleActiveJob(snap.jobs);
    expect(snap.attempts).toHaveLength(1);
    expect(snap.audit).toHaveLength(2);
  });

  it('reuses an existing RETRY_WAIT job and clears its backoff', async () => {
    const { app } = await seed('NEEDS_RESUBMISSION', 'RETRY_WAIT');
    await prisma.verificationJob.updateMany({ where: { applicationId: app.id }, data: { runAfter: new Date(Date.now() + 60 * 60_000), attempts: 3, lastError: 'Verification processing failed' } });
    const result = await service.resubmit(app.userId, app.id, { studentId: 'STU-RETRY-1', evidenceType: 'STUDENT_ID' as any }, file('STU-RETRY-1'));
    const snap = await snapshot(app.id, app.userId);

    expect(result.application.status).toBe('SUBMITTED');
    expect(snap.jobs).toHaveLength(1);
    expect(snap.jobs[0].status).toBe('PENDING');
    expect(snap.jobs[0].attempts).toBe(0);
    expect(snap.jobs[0].lastError).toBeNull();
    expect(snap.jobs[0].runAfter.getTime()).toBeLessThanOrEqual(Date.now());
    expectSingleActiveJob(snap.jobs);
  });

  it('allows only one of two concurrent resubmissions to win', async () => {
    const { app } = await seed('NEEDS_RESUBMISSION', 'PENDING');
    const results = await Promise.allSettled([
      service.resubmit(app.userId, app.id, { studentId: 'STU-CONCURRENT-1', evidenceType: 'STUDENT_ID' as any }, file('STU-CONCURRENT-1')),
      service.resubmit(app.userId, app.id, { studentId: 'STU-CONCURRENT-2', evidenceType: 'STUDENT_ID' as any }, file('STU-CONCURRENT-2')),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(ConflictException);
    const snap = await snapshot(app.id, app.userId);
    expect(snap.application?.status).toBe('SUBMITTED');
    expect(snap.application?.submissionCount).toBe(2);
    expectSingleActiveJob(snap.jobs);
    expect(snap.evidence).toHaveLength(1);
    expect(snap.attempts).toHaveLength(1);
    expect(snap.audit.filter((row) => row.action === 'MEMBERSHIP_APPLICATION_RESUBMITTED')).toHaveLength(1);
    expect(snap.notifications).toHaveLength(1);
  });

  it('supports repeated resubmission after a previous resubmission', async () => {
    const { app } = await seed('NEEDS_RESUBMISSION', 'PENDING');
    await service.resubmit(app.userId, app.id, { studentId: 'STU-REPEAT-1', evidenceType: 'STUDENT_ID' as any }, file('STU-REPEAT-1'));
    await prisma.membershipApplication.update({ where: { id: app.id }, data: { status: 'NEEDS_RESUBMISSION' as any } });
    const second = await service.resubmit(app.userId, app.id, { studentId: 'STU-REPEAT-2', evidenceType: 'OFFICIAL_EMAIL' as any }, file('STU-REPEAT-2'));
    const snap = await snapshot(app.id, app.userId);

    expect(second.application.status).toBe('SUBMITTED');
    expect(snap.application?.status).toBe('SUBMITTED');
    expect(snap.application?.submissionCount).toBe(3);
    expect(decryptStudentIdentifier(snap.application!.studentId)).toBe('STU-REPEAT-2');
    expect(snap.jobs).toHaveLength(1);
    expectSingleActiveJob(snap.jobs);
    expect(snap.attempts).toHaveLength(1);
    expect(snap.evidence).toHaveLength(2);
    expect(snap.audit.filter((row) => row.action === 'MEMBERSHIP_APPLICATION_RESUBMITTED')).toHaveLength(2);
    expect(snap.notifications).toHaveLength(2);
  });

  it('terminalizes the original job and creates a fresh active job after a full review/processing cycle', async () => {
    const { app } = await seed('NEEDS_RESUBMISSION', 'PENDING');
    await service.resubmit(app.userId, app.id, { studentId: 'STU-CYCLE-1', evidenceType: 'STUDENT_ID' as any }, file('STU-CYCLE-1'));
    const firstJob = await prisma.verificationJob.findFirstOrThrow({ where: { applicationId: app.id } });

    await prisma.verificationJob.update({ where: { id: firstJob.id }, data: { status: 'COMPLETED' as any, leaseUntil: null } });
    await prisma.membershipApplication.update({ where: { id: app.id }, data: { status: 'REVIEW_REQUIRED' as any } });
    await prisma.verificationAttempt.create({
      data: {
        applicationId: app.id,
        sourceKind: 'ADMIN_REVIEW',
        outcome: 'INCONCLUSIVE',
        reasonCodes: ['DOCUMENT_UNREADABLE'],
        attemptNo: 2,
        policyVersion: 'manual-review-v1',
        startedAt: new Date(),
        completedAt: new Date(),
      },
    });
    await prisma.membershipApplication.update({ where: { id: app.id }, data: { status: 'NEEDS_RESUBMISSION' as any } });

    await service.resubmit(app.userId, app.id, { studentId: 'STU-CYCLE-2', evidenceType: 'STUDENT_ID' as any }, file('STU-CYCLE-2'));
    const snap = await snapshot(app.id, app.userId);

    expect(snap.jobs).toHaveLength(2);
    expect(snap.jobs[0].status).toBe('COMPLETED');
    expect(snap.jobs[1].status).toBe('PENDING');
    expectSingleActiveJob(snap.jobs);
    expect(snap.application?.status).toBe('SUBMITTED');
    expect(snap.application?.submissionCount).toBe(3);
    expect(snap.attempts.map((row) => row.attemptNo)).toEqual([1, 2]);
    expect(snap.audit.filter((row) => row.action === 'MEMBERSHIP_APPLICATION_RESUBMITTED')).toHaveLength(2);
  });
});
