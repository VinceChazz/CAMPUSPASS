import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

export type ManagedRole = 'STUDENT' | 'ADMIN' | 'STAFF' | 'ORGANIZER';

/**
 * Account-level mutations that must invalidate existing sessions. Every write
 * here bumps `User.updatedAt`, which changes the session version embedded in
 * outstanding tokens, so they stop working on their next request.
 */
@Injectable()
export class AccountService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Replaces the account's roles and revokes all of its sessions. An empty
   * list deactivates the account: it can no longer log in or call protected routes.
   */
  async setRoles(userId: string, roles: ManagedRole[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id: userId }, select: { updatedAt: true } });
      if (!current) throw new NotFoundException('Account not found');
      await tx.userRole.deleteMany({ where: { userId } });
      const unique = [...new Set(roles)];
      if (unique.length) {
        await tx.userRole.createMany({ data: unique.map((role) => ({ userId, role })) });
      }
      await tx.user.update({ where: { id: userId }, data: { updatedAt: nextSessionVersion(current.updatedAt) } });
    });
  }

  /** Grants ORGANIZER without changing any unrelated roles. */
  async grantOrganizer(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: userId },
        select: { updatedAt: true, roles: { select: { role: true } } },
      });
      if (!current) throw new NotFoundException('Account not found');
      if (current.roles.some((row: { role: string }) => row.role === 'ORGANIZER')) return;

      await tx.userRole.create({ data: { userId, role: 'ORGANIZER' } });
      await tx.user.update({ where: { id: userId }, data: { updatedAt: nextSessionVersion(current.updatedAt) } });
    });
  }

  /** Revokes ORGANIZER only, preserving every unrelated role. */
  async revokeOrganizer(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: userId },
        select: { updatedAt: true, roles: { select: { role: true } } },
      });
      if (!current) throw new NotFoundException('Account not found');
      if (!current.roles.some((row: { role: string }) => row.role === 'ORGANIZER')) return;

      await tx.userRole.deleteMany({ where: { userId, role: 'ORGANIZER' } });
      await tx.user.update({ where: { id: userId }, data: { updatedAt: nextSessionVersion(current.updatedAt) } });
    });
  }

  /** Invalidates every outstanding session for the account (logout everywhere). */
  async revokeSessions(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findUnique({ where: { id: userId }, select: { updatedAt: true } });
      if (!current) throw new NotFoundException('Account not found');
      await tx.user.update({ where: { id: userId }, data: { updatedAt: nextSessionVersion(current.updatedAt) } });
    });
  }
}

/** Strictly greater than the previous version, so two revocations in the same millisecond still differ. */
export function nextSessionVersion(previous: Date, now = Date.now()): Date {
  return new Date(Math.max(now, previous.getTime() + 1));
}
