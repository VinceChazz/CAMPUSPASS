import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

/** Shared eligibility primitive for institution-only policies (for example, future event access). */
@Injectable()
export class MembershipEligibilityService {
  constructor(private readonly prisma: PrismaService) {}

  async hasActiveVerifiedMembership(userId: string, institutionId: string): Promise<boolean> {
    const membership = await this.prisma.institutionMembership.findFirst({
      where: {
        userId,
        institutionId,
        status: 'VERIFIED',
        isCurrent: true,
        institution: { active: true },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true },
    });
    return membership !== null;
  }
}
