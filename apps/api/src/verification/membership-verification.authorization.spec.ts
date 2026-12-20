import { ForbiddenException } from '@nestjs/common';
import { MembershipVerificationService } from './membership-verification.service';
describe('institutional review authorization', () => {
  it('denies reviewers without an institution scope', async () => {
    const prisma: any = { institutionAdminScope: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new MembershipVerificationService(prisma, {} as any, {} as any, {} as any);
    await expect(service.listReviewQueue('admin-1')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('prevents evidence access outside the reviewer institution scope', async () => {
    const storage = { get: jest.fn() };
    const prisma: any = {
      applicationEvidence: { findUnique: jest.fn().mockResolvedValue({ id: 'evidence-1', storageKey: 'ev/fake', contentType: 'image/png', deletedAt: null, status: 'READY', application: { institutionId: 'inst-other' } }) },
      institutionAdminScope: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new MembershipVerificationService(prisma, storage as any, {} as any, {} as any);
    await expect(service.getAdminEvidence('admin-1', 'evidence-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(storage.get).not.toHaveBeenCalled();
  });
  it('does not retrieve another student evidence object by guessed ID', async () => {
    const storage = { get: jest.fn() };
    const prisma: any = { applicationEvidence: { findFirst: jest.fn().mockResolvedValue(null) } };
    const service = new MembershipVerificationService(prisma, storage as any, {} as any, {} as any);
    await expect(service.getStudentEvidence('student-a', 'evidence-of-student-b')).rejects.toThrow('Evidence not found');
    expect(storage.get).not.toHaveBeenCalled();
  });
  it('does not reveal review details for an out-of-scope institution', async () => {
    const prisma: any = {
      membershipApplication: { findUnique: jest.fn().mockResolvedValue({ id: 'app', institutionId: 'inst-other' }) },
      institutionAdminScope: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new MembershipVerificationService(prisma, {} as any, {} as any, {} as any);
    await expect(service.reviewDetail('admin-1', 'app')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
