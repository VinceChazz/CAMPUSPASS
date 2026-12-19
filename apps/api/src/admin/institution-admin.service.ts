import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MembershipStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { isUniqueConstraintError } from '../prisma/prisma-errors';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { CreateMembershipDto } from './dto/create-membership.dto';
import { ListInstitutionsQueryDto } from './dto/list-institutions.query.dto';
import { ListMembershipsQueryDto } from './dto/list-memberships.query.dto';
import { MembershipDecisionDto, MembershipRejectionDto, MembershipRevocationDto } from './dto/membership-decision.dto';
import { UpdateInstitutionDto } from './dto/update-institution.dto';

const membershipInclude = {
  user: { select: { id: true, email: true, profile: { select: { name: true } } } },
  institution: { select: { id: true, code: true, name: true, active: true } },
  department: { select: { id: true, code: true, name: true, active: true } },
} satisfies Prisma.InstitutionMembershipInclude;

@Injectable()
export class InstitutionAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async listInstitutions(query: ListInstitutionsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 25, 100);
    const [total, items] = await Promise.all([
      this.prisma.institution.count(),
      this.prisma.institution.findMany({
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { _count: { select: { departments: true, memberships: true } } },
      }),
    ]);
    return {
      items: items.map(({ _count, ...institution }) => ({ ...institution, counts: _count })),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async institutionDetail(id: string) {
    const institution = await this.prisma.institution.findUnique({
      where: { id },
      include: { _count: { select: { departments: true, memberships: true } } },
    });
    if (!institution) throw new NotFoundException('Institution not found');
    const { _count, ...data } = institution;
    return { institution: { ...data, counts: _count } };
  }

  async updateInstitution(id: string, dto: UpdateInstitutionDto, actorId: string) {
    if (!Object.keys(dto).length) throw new BadRequestException('At least one institution field is required');
    await this.requireInstitution(id);
    const institution = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.institution.update({
        where: { id },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.shortName !== undefined && { shortName: dto.shortName.trim() }),
          ...(dto.institutionType !== undefined && { institutionType: dto.institutionType.trim() }),
          ...(dto.location !== undefined && { location: dto.location.trim() }),
        },
      });
      await this.audit(tx, actorId, 'INSTITUTION_UPDATE', 'Institution', id, {
        fields: Object.keys(dto),
      });
      return updated;
    });
    return { institution };
  }

  async setInstitutionActive(id: string, active: boolean, actorId: string) {
    const current = await this.requireInstitution(id);
    if (current.active === active) return { institution: current };
    const institution = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.institution.update({ where: { id }, data: { active } });
      await this.audit(tx, actorId, active ? 'INSTITUTION_ACTIVATE' : 'INSTITUTION_DEACTIVATE', 'Institution', id, {
        active,
      });
      return updated;
    });
    return { institution };
  }

  async listDepartments(institutionId: string, active?: boolean) {
    await this.requireInstitution(institutionId);
    const departments = await this.prisma.department.findMany({
      where: { institutionId, ...(active !== undefined && { active }) },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return { items: departments };
  }

  async departmentDetail(institutionId: string, departmentId: string) {
    const department = await this.prisma.department.findFirst({ where: { id: departmentId, institutionId } });
    if (!department) throw new NotFoundException('Department not found');
    return { department };
  }

  async createDepartment(institutionId: string, dto: CreateDepartmentDto, actorId: string) {
    const institution = await this.requireInstitution(institutionId);
    if (!institution.active) throw new ConflictException('Departments cannot be added to an inactive institution');
    const code = dto.code.trim().toUpperCase();
    try {
      const department = await this.prisma.$transaction(async (tx) => {
        const created = await tx.department.create({
          data: {
            institutionId,
            code,
            name: dto.name.trim(),
            description: dto.description?.trim() || null,
          },
        });
        await this.audit(tx, actorId, 'DEPARTMENT_CREATE', 'Department', created.id, {
          institutionId,
          code,
          name: created.name,
        });
        return created;
      });
      return { department };
    } catch (error) {
      if (isUniqueConstraintError(error)) throw new ConflictException('Department code already exists in this institution');
      throw error;
    }
  }

  async updateDepartment(institutionId: string, departmentId: string, dto: UpdateDepartmentDto, actorId: string) {
    if (!Object.keys(dto).length) throw new BadRequestException('At least one department field is required');
    const existing = await this.requireDepartment(institutionId, departmentId);
    const department = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.department.update({
        where: { id: existing.id },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.description !== undefined && { description: dto.description?.trim() || null }),
        },
      });
      await this.audit(tx, actorId, 'DEPARTMENT_UPDATE', 'Department', departmentId, {
        fields: Object.keys(dto),
        institutionId,
      });
      return updated;
    });
    return { department };
  }

  async setDepartmentActive(institutionId: string, departmentId: string, active: boolean, actorId: string) {
    const existing = await this.requireDepartment(institutionId, departmentId);
    if (existing.active === active) return { department: existing };
    const department = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.department.update({ where: { id: existing.id }, data: { active } });
      await this.audit(tx, actorId, active ? 'DEPARTMENT_ACTIVATE' : 'DEPARTMENT_DEACTIVATE', 'Department', departmentId, {
        institutionId,
        active,
      });
      return updated;
    });
    return { department };
  }

  async createMembership(dto: CreateMembershipDto, actorId: string) {
    const [user, institution] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: dto.userId }, select: { id: true } }),
      this.requireInstitution(dto.institutionId),
    ]);
    if (!user) throw new NotFoundException('User not found');
    if (!institution.active) throw new ConflictException('Memberships cannot be created for an inactive institution');
    if (dto.departmentId) {
      const department = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, institutionId: dto.institutionId, active: true },
        select: { id: true },
      });
      if (!department) throw new NotFoundException('Department not found in this institution');
    }

    try {
      const membership = await this.prisma.$transaction(async (tx) => {
        const created = await tx.institutionMembership.create({
          data: {
            userId: dto.userId,
            institutionId: dto.institutionId,
            departmentId: dto.departmentId ?? null,
            status: 'PENDING',
            evidenceType: dto.evidenceType ?? null,
            evidenceReference: dto.evidenceReference?.trim() || null,
            evidenceNote: dto.evidenceNote?.trim() || null,
            isCurrent: true,
          },
          include: membershipInclude,
        });
        await this.audit(tx, actorId, 'MEMBERSHIP_CREATE', 'InstitutionMembership', created.id, {
          institutionId: dto.institutionId,
          departmentId: dto.departmentId ?? null,
          status: 'PENDING',
          evidenceType: dto.evidenceType ?? null,
          hasEvidenceReference: Boolean(dto.evidenceReference?.trim()),
          hasEvidenceNote: Boolean(dto.evidenceNote?.trim()),
        });
        return created;
      });
      return { membership: this.safeMembership(membership) };
    } catch (error) {
      if (isUniqueConstraintError(error)) throw new ConflictException('A current membership already exists for this user and institution');
      throw error;
    }
  }

  async listMemberships(query: ListMembershipsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 25, 100);
    const where: Prisma.InstitutionMembershipWhereInput = {
      ...(query.institutionId && { institutionId: query.institutionId }),
      ...(query.departmentId && { departmentId: query.departmentId }),
      ...(query.status && { status: query.status }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.institutionMembership.count({ where }),
      this.prisma.institutionMembership.findMany({
        where,
        include: membershipInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return {
      items: rows.map((row) => this.safeMembership(row)),
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async membershipDetail(id: string) {
    const row = await this.prisma.institutionMembership.findUnique({
      where: { id },
      include: membershipInclude,
    });
    if (!row) throw new NotFoundException('Membership not found');
    const history = await this.prisma.auditLog.findMany({
      where: { entityType: 'InstitutionMembership', entityId: id },
      select: { id: true, actorId: true, action: true, metadata: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return {
      membership: this.safeMembership(row),
      decisionHistory: history,
    };
  }

  async approveMembership(id: string, dto: MembershipDecisionDto, actorId: string) {
    const existing = await this.requireMembership(id);
    this.assertPending(existing);
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (expiresAt && expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Membership expiry must be in the future');
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.institutionMembership.updateMany({
        where: { id, status: 'PENDING', isCurrent: true },
        data: { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: actorId, expiresAt },
      });
      if (!changed.count) throw new ConflictException('Membership is no longer pending');
      await this.audit(tx, actorId, 'MEMBERSHIP_APPROVE', 'InstitutionMembership', id, {
        decision: 'APPROVED',
        reason: dto.reason?.trim() || null,
        expiresAt: expiresAt?.toISOString() ?? null,
        evidenceType: existing.evidenceType,
        departmentId: existing.departmentId,
      });
    });
    return this.membershipDetail(id);
  }

  async rejectMembership(id: string, dto: MembershipRejectionDto, actorId: string) {
    const existing = await this.requireMembership(id);
    this.assertPending(existing);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.institutionMembership.updateMany({
        where: { id, status: 'PENDING', isCurrent: true },
        data: { status: 'REJECTED', isCurrent: false, rejectedAt: new Date(), rejectedById: actorId },
      });
      if (!changed.count) throw new ConflictException('Membership is no longer pending');
      await this.audit(tx, actorId, 'MEMBERSHIP_REJECT', 'InstitutionMembership', id, {
        decision: 'REJECTED',
        reason: dto.reason.trim(),
        evidenceType: existing.evidenceType,
        departmentId: existing.departmentId,
      });
    });
    return this.membershipDetail(id);
  }

  async revokeMembership(id: string, dto: MembershipRevocationDto, actorId: string, decision: 'SUSPEND' | 'DEACTIVATE') {
    const existing = await this.requireMembership(id);
    if (!existing.isCurrent || !(['PENDING', 'VERIFIED'] as MembershipStatus[]).includes(existing.status)) {
      throw new ConflictException('Only a current membership can be suspended or deactivated');
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.institutionMembership.updateMany({
        where: { id, status: { in: ['PENDING', 'VERIFIED'] }, isCurrent: true },
        data: {
          status: decision === 'SUSPEND' ? 'SUSPENDED' : 'DEACTIVATED',
          isCurrent: false,
          revokedAt: new Date(),
          revokedById: actorId,
        },
      });
      if (!changed.count) throw new ConflictException('Membership is no longer active');
      await this.audit(tx, actorId, decision === 'SUSPEND' ? 'MEMBERSHIP_SUSPEND' : 'MEMBERSHIP_DEACTIVATE', 'InstitutionMembership', id, {
        decision,
        reason: dto.reason.trim(),
        previousStatus: existing.status,
        evidenceType: existing.evidenceType,
        departmentId: existing.departmentId,
      });
    });
    return this.membershipDetail(id);
  }

  private async requireInstitution(id: string) {
    const institution = await this.prisma.institution.findUnique({ where: { id } });
    if (!institution) throw new NotFoundException('Institution not found');
    return institution;
  }

  private async requireDepartment(institutionId: string, departmentId: string) {
    const department = await this.prisma.department.findFirst({ where: { id: departmentId, institutionId } });
    if (!department) throw new NotFoundException('Department not found');
    return department;
  }

  private async requireMembership(id: string) {
    const membership = await this.prisma.institutionMembership.findUnique({ where: { id } });
    if (!membership) throw new NotFoundException('Membership not found');
    return membership;
  }

  private assertPending(membership: { status: MembershipStatus; isCurrent: boolean }) {
    if (membership.status !== 'PENDING' || !membership.isCurrent) {
      throw new ConflictException('Only a current pending membership can be approved or rejected');
    }
  }

  private safeMembership<T extends {
    evidenceReference?: string | null;
    evidenceNote?: string | null;
  }>(row: T) {
    const { evidenceReference: _reference, evidenceNote: _note, ...safe } = row;
    return safe;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await tx.auditLog.create({ data: { actorId, action, entityType, entityId, metadata } });
  }
}
