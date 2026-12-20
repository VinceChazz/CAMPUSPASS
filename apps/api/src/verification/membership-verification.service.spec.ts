import { MembershipVerificationService } from './membership-verification.service';
import { SyntheticInstitutionProvider } from './providers';
import { ConflictException } from '@nestjs/common';
describe('verification job worker', () => {
  it('claims a job once and routes source-unavailable cases to manual review', async () => {
    const job = { id: 'job-1', attempts: 0 };
    const submittedAt = new Date();
    const application = { id: 'app-1', status: 'PROCESSING', institutionId: 'inst-1', userId: 'user-1', studentId: 'S-1', lastSubmittedAt: submittedAt, institution: { name: 'Example University' }, department: null, user: { profile: { name: 'Student' } }, evidence: [] };
    const calls: any[] = [];
    const db: any = {
      verificationJob: { findFirst: jest.fn().mockResolvedValue(job), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue({ ...job, application }), update: jest.fn(async x => calls.push(x.data)) },
      membershipApplication: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn(async x => calls.push({ application: x.data })), findUnique: jest.fn().mockResolvedValue({ status: 'PROCESSING', lastSubmittedAt: submittedAt }) },
      applicationEvidence: {}, verificationAttempt: { create: jest.fn(), count: jest.fn().mockResolvedValue(0) }, institutionalProviderConfig: { findFirst: jest.fn().mockResolvedValue(null) },
      notification: { create: jest.fn() }, auditLog: { create: jest.fn() },
    };
    const prisma: any = { ...db };
    const worker = new MembershipVerificationService(prisma, {} as any, {} as any, new SyntheticInstitutionProvider());
    expect(await worker.runOne()).toBe(true);
    expect(db.verificationAttempt.create).toHaveBeenCalledTimes(2);
    expect(db.membershipApplication.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'REVIEW_REQUIRED' } }));
    expect(db.verificationJob.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED', leaseUntil: null }) }));
    expect(db.notification.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ title: 'Manual review required' }) }));
  });
  it('does not process a row when a competing worker obtained the lease', async () => {
    const db: any = { verificationJob: { findFirst: jest.fn().mockResolvedValue({ id: 'job-2', attempts: 0 }), updateMany: jest.fn().mockResolvedValue({ count: 0 }) } };
    const worker = new MembershipVerificationService(db, {} as any, {} as any, {} as any);
    expect(await worker.runOne()).toBe(false);
    expect(db.verificationJob.update).toBeUndefined();
  });
});

describe('membership resubmission lifecycle', () => {
  it('rejects a resubmission if the application leaves NEEDS_RESUBMISSION during upload', async () => {
    const previousKey = process.env.STUDENT_ID_ENCRYPTION_KEY;
    process.env.STUDENT_ID_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64url');
    try {
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      membershipApplication: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      applicationEvidence: { create: jest.fn() },
      verificationJob: { create: jest.fn() },
    };
    const prisma: any = {
      membershipApplication: { findFirst: jest.fn().mockResolvedValue({ id: 'app-1', status: 'NEEDS_RESUBMISSION' }) },
      $transaction: jest.fn(async (callback: (client: any) => Promise<void>) => callback(tx)),
    };
    const storage = {
      put: jest.fn().mockResolvedValue({ key: 'ev/00000000-0000-4000-8000-000000000000', contentType: 'image/png', sizeBytes: 24, sha256: 'a'.repeat(64) }),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    const worker = new MembershipVerificationService(prisma, storage as any, {} as any, {} as any);

    await expect(worker.resubmit(
      'user-1',
      'app-1',
      { studentId: 'STUDENT-1', evidenceType: 'STUDENT_ID' as any },
      { buffer: Buffer.alloc(24), mimetype: 'image/png', originalname: 'card.png' } as any,
    )).rejects.toBeInstanceOf(ConflictException);

    expect(tx.applicationEvidence.create).not.toHaveBeenCalled();
    expect(tx.verificationJob.create).not.toHaveBeenCalled();
    expect(storage.remove).toHaveBeenCalledWith('ev/00000000-0000-4000-8000-000000000000');
    } finally {
      if (previousKey === undefined) delete process.env.STUDENT_ID_ENCRYPTION_KEY;
      else process.env.STUDENT_ID_ENCRYPTION_KEY = previousKey;
    }
  });
});
