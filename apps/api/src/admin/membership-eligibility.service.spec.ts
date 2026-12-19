import { MembershipEligibilityService } from './membership-eligibility.service';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INSTITUTION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('MembershipEligibilityService', () => {
  it('returns true only for active, current, unexpired verified membership at an active institution', async () => {
    const prisma: any = { institutionMembership: { findFirst: jest.fn().mockResolvedValue({ id: 'membership' }) } };
    const service = new MembershipEligibilityService(prisma);
    await expect(service.hasActiveVerifiedMembership(USER, INSTITUTION)).resolves.toBe(true);
    expect(prisma.institutionMembership.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        userId: USER,
        institutionId: INSTITUTION,
        status: 'VERIFIED',
        isCurrent: true,
        institution: { active: true },
        OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      }),
      select: { id: true },
    });
  });

  it('returns false when there is no qualifying membership, including expired or revoked cases', async () => {
    const prisma: any = { institutionMembership: { findFirst: jest.fn().mockResolvedValue(null) } };
    const service = new MembershipEligibilityService(prisma);
    await expect(service.hasActiveVerifiedMembership(USER, INSTITUTION)).resolves.toBe(false);
  });
});
