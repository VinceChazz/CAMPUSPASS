import { NotFoundException } from '@nestjs/common';
import { AccountService, nextSessionVersion } from './account.service';

describe('nextSessionVersion', () => {
  it('moves forward even when the clock has not advanced', () => {
    const previous = new Date('2026-12-01T10:00:00.000Z');
    expect(nextSessionVersion(previous, previous.getTime()).getTime()).toBe(previous.getTime() + 1);
    expect(nextSessionVersion(previous, previous.getTime() + 500).getTime()).toBe(previous.getTime() + 500);
  });
});

describe('AccountService', () => {
  const previous = new Date('2026-12-01T10:00:00.000Z');

  function harness(existing: Date | null, roles: string[] = []) {
    const tx: any = {
      user: {
        findUnique: jest.fn(async () => (existing ? {
          updatedAt: existing,
          roles: roles.map((role) => ({ role })),
        } : null)),
        update: jest.fn(async () => ({})),
      },
      userRole: {
        deleteMany: jest.fn(async () => ({})),
        createMany: jest.fn(async () => ({})),
        create: jest.fn(async () => ({})),
      },
    };
    const prisma = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
    return { service: new AccountService(prisma as any), tx };
  }

  it('replaces roles and bumps the session version in one transaction', async () => {
    const { service, tx } = harness(previous);
    await service.setRoles('user-1', ['STAFF', 'STAFF', 'ADMIN']);

    expect(tx.userRole.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.userRole.createMany).toHaveBeenCalledWith({
      data: [
        { userId: 'user-1', role: 'STAFF' },
        { userId: 'user-1', role: 'ADMIN' },
      ],
    });
    const bumped = tx.user.update.mock.calls[0][0].data.updatedAt as Date;
    expect(bumped.getTime()).toBeGreaterThan(previous.getTime());
  });

  it('deactivates an account when given an empty role list', async () => {
    const { service, tx } = harness(previous);
    await service.setRoles('user-1', []);
    expect(tx.userRole.createMany).not.toHaveBeenCalled();
    expect(tx.user.update).toHaveBeenCalled();
  });

  it('assigns ORGANIZER without replacing existing roles', async () => {
    const { service, tx } = harness(previous, ['STUDENT']);
    await service.grantOrganizer('user-1');

    expect(tx.userRole.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', role: 'ORGANIZER' },
    });
    expect(tx.userRole.deleteMany).not.toHaveBeenCalled();
    expect(tx.user.update).toHaveBeenCalled();
  });

  it('revokes ORGANIZER while preserving STUDENT and ADMIN', async () => {
    const { service, tx } = harness(previous, ['STUDENT', 'ADMIN', 'ORGANIZER']);
    await service.revokeOrganizer('user-1');

    expect(tx.userRole.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', role: 'ORGANIZER' },
    });
    expect(tx.user.update).toHaveBeenCalled();
  });

  it('does not bump sessions or write roles when an organizer grant is unchanged', async () => {
    const { service, tx } = harness(previous, ['STUDENT', 'ORGANIZER']);
    await service.grantOrganizer('user-1');

    expect(tx.userRole.create).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('revokes all sessions for an account', async () => {
    const { service, tx } = harness(previous);
    await service.revokeSessions('user-1');
    expect(tx.user.update.mock.calls[0][0].data.updatedAt.getTime()).toBeGreaterThan(previous.getTime());
  });

  it('returns 404 for unknown accounts without writing anything', async () => {
    const { service, tx } = harness(null);
    await expect(service.setRoles('missing', ['STUDENT'])).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.revokeSessions('missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
