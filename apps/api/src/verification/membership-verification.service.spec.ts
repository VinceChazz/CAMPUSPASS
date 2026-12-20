import { MembershipVerificationService } from './membership-verification.service';
import { SyntheticInstitutionProvider } from './providers';
describe('verification job worker', () => {
  it('claims a job once and routes source-unavailable cases to manual review', async () => {
    const job = { id: 'job-1', attempts: 0 };
    const application = { id: 'app-1', status: 'PROCESSING', institutionId: 'inst-1', userId: 'user-1', studentId: 'S-1', institution: { name: 'Example University' }, department: null, user: { profile: { name: 'Student' } }, evidence: [] };
    const calls: any[] = [];
    const db: any = {
      verificationJob: { findFirst: jest.fn().mockResolvedValue(job), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUnique: jest.fn().mockResolvedValue({ ...job, application }), update: jest.fn(async x => calls.push(x.data)) },
      membershipApplication: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn(async x => calls.push({ application: x.data })) },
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
