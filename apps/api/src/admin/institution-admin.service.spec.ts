import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { InstitutionAdminService } from './institution-admin.service';

const ACTOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INSTITUTION = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DEPARTMENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const MEMBER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const MEMBERSHIP = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function fixture() {
  const tx: any = {
    institution: { update: jest.fn() },
    department: { create: jest.fn(), update: jest.fn() },
    institutionMembership: { create: jest.fn(), updateMany: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma: any = {
    institution: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    department: { findMany: jest.fn(), findFirst: jest.fn() },
    user: { findUnique: jest.fn() },
    institutionMembership: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    auditLog: { findMany: jest.fn() },
    $transaction: jest.fn(async (callback: any) => callback(tx)),
  };
  return { service: new InstitutionAdminService(prisma), prisma, tx };
}

const institutionRow = { id: INSTITUTION, code: 'VFSTR', name: 'VFSTR', active: true };
const membershipRow = {
  id: MEMBERSHIP,
  userId: MEMBER,
  institutionId: INSTITUTION,
  departmentId: DEPARTMENT,
  status: 'PENDING',
  isCurrent: true,
  evidenceType: 'STUDENT_ID',
  evidenceReference: 'sensitive-ref',
  evidenceNote: 'sensitive-note',
};

describe('InstitutionAdminService', () => {
  it('updates institution metadata without allowing immutable code mutation and audits the actor', async () => {
    const { service, prisma, tx } = fixture();
    prisma.institution.findUnique.mockResolvedValue(institutionRow);
    tx.institution.update.mockResolvedValue({ ...institutionRow, name: 'Updated VFSTR' });
    const result = await service.updateInstitution(INSTITUTION, { name: 'Updated VFSTR' }, ACTOR);
    expect(result.institution.name).toBe('Updated VFSTR');
    expect(tx.institution.update).toHaveBeenCalledWith({ where: { id: INSTITUTION }, data: { name: 'Updated VFSTR' } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ actorId: ACTOR, action: 'INSTITUTION_UPDATE', entityId: INSTITUTION }),
    }));
    await expect(service.updateInstitution(INSTITUTION, {} as any, ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('activates/deactivates institutions rather than deleting them', async () => {
    const { service, prisma, tx } = fixture();
    prisma.institution.findUnique.mockResolvedValue(institutionRow);
    tx.institution.update.mockResolvedValue({ ...institutionRow, active: false });
    await service.setInstitutionActive(INSTITUTION, false, ACTOR);
    expect(tx.institution.update).toHaveBeenCalledWith({ where: { id: INSTITUTION }, data: { active: false } });
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'INSTITUTION_DEACTIVATE', actorId: ACTOR }),
    }));
  });

  it('normalizes department codes and rejects a department from another institution', async () => {
    const { service, prisma, tx } = fixture();
    prisma.institution.findUnique.mockResolvedValue(institutionRow);
    tx.department.create.mockResolvedValue({ id: DEPARTMENT, code: 'CSE', institutionId: INSTITUTION });
    const result = await service.createDepartment(INSTITUTION, { code: ' cse ', name: 'Computer Science' }, ACTOR);
    expect(result.department.code).toBe('CSE');
    expect(tx.department.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ code: 'CSE' }) }));

    prisma.department.findFirst.mockResolvedValue(null);
    await expect(service.departmentDetail(INSTITUTION, DEPARTMENT)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('translates a unique department constraint into a clear conflict', async () => {
    const { service, prisma } = fixture();
    prisma.institution.findUnique.mockResolvedValue(institutionRow);
    const duplicate = new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' });
    prisma.$transaction.mockRejectedValue(duplicate);
    await expect(service.createDepartment(INSTITUTION, { code: 'CSE', name: 'Computer Science' }, ACTOR))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('creates a pending membership without exposing sensitive evidence and logs evidence metadata', async () => {
    const { service, prisma, tx } = fixture();
    prisma.user.findUnique.mockResolvedValue({ id: MEMBER });
    prisma.institution.findUnique.mockResolvedValue(institutionRow);
    prisma.department.findFirst.mockResolvedValue({ id: DEPARTMENT });
    tx.institutionMembership.create.mockResolvedValue(membershipRow);
    const created = await service.createMembership({
      userId: MEMBER,
      institutionId: INSTITUTION,
      departmentId: DEPARTMENT,
      evidenceType: 'STUDENT_ID',
      evidenceReference: 'sensitive-ref',
      evidenceNote: 'sensitive-note',
    }, ACTOR);
    expect(created.membership).toMatchObject({ status: 'PENDING', departmentId: DEPARTMENT });
    expect(created.membership).not.toHaveProperty('evidenceReference');
    expect(created.membership).not.toHaveProperty('evidenceNote');
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'MEMBERSHIP_CREATE', actorId: ACTOR,
        metadata: expect.objectContaining({ evidenceType: 'STUDENT_ID', hasEvidenceReference: true }),
      }),
    }));
  });

  it('checks department institution ownership before creating membership', async () => {
    const { service, prisma } = fixture();
    prisma.user.findUnique.mockResolvedValue({ id: MEMBER });
    prisma.institution.findUnique.mockResolvedValue(institutionRow);
    prisma.department.findFirst.mockResolvedValue(null);
    await expect(service.createMembership({ userId: MEMBER, institutionId: INSTITUTION, departmentId: DEPARTMENT }, ACTOR))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('approves pending membership atomically and records actor, reason, evidence and decision time in history', async () => {
    const { service, prisma, tx } = fixture();
    prisma.institutionMembership.findUnique.mockResolvedValue(membershipRow);
    prisma.institutionMembership.findUnique.mockResolvedValueOnce(membershipRow).mockResolvedValue(membershipRow);
    tx.institutionMembership.updateMany.mockResolvedValue({ count: 1 });
    prisma.auditLog.findMany.mockResolvedValue([]);
    await service.approveMembership(MEMBERSHIP, { reason: 'Evidence reviewed' }, ACTOR);
    expect(tx.institutionMembership.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: MEMBERSHIP, status: 'PENDING', isCurrent: true },
      data: expect.objectContaining({ status: 'VERIFIED', verifiedById: ACTOR, verifiedAt: expect.any(Date) }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'MEMBERSHIP_APPROVE', actorId: ACTOR,
        metadata: expect.objectContaining({ reason: 'Evidence reviewed', decision: 'APPROVED', evidenceType: 'STUDENT_ID' }),
      }),
    }));
  });

  it('requires and records a rejection reason, preserving the membership as historical', async () => {
    const { service, prisma, tx } = fixture();
    prisma.institutionMembership.findUnique.mockResolvedValue(membershipRow);
    tx.institutionMembership.updateMany.mockResolvedValue({ count: 1 });
    prisma.institutionMembership.findUnique.mockResolvedValue(membershipRow);
    prisma.auditLog.findMany.mockResolvedValue([]);
    await service.rejectMembership(MEMBERSHIP, { reason: 'Evidence is unreadable' }, ACTOR);
    expect(tx.institutionMembership.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'REJECTED', isCurrent: false, rejectedById: ACTOR, rejectedAt: expect.any(Date) }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'MEMBERSHIP_REJECT', metadata: expect.objectContaining({ reason: 'Evidence is unreadable' }) }),
    }));
  });

  it('suspends memberships using the existing REVOKED state and records a separate auditable decision', async () => {
    const { service, prisma, tx } = fixture();
    prisma.institutionMembership.findUnique
      .mockResolvedValueOnce({ ...membershipRow, status: 'VERIFIED' })
      .mockResolvedValue({ ...membershipRow, status: 'REVOKED', isCurrent: false });
    tx.institutionMembership.updateMany.mockResolvedValue({ count: 1 });
    prisma.auditLog.findMany.mockResolvedValue([]);
    await service.revokeMembership(MEMBERSHIP, { reason: 'Review required' }, ACTOR, 'SUSPEND');
    expect(tx.institutionMembership.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'REVOKED', isCurrent: false, revokedById: ACTOR, revokedAt: expect.any(Date) }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'MEMBERSHIP_SUSPEND', metadata: expect.objectContaining({ decision: 'SUSPEND' }) }),
    }));
  });
});
