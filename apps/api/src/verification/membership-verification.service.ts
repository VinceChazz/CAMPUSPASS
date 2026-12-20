import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { PrivateEvidenceStorage } from '../storage/private-evidence.storage';
import { MembershipEvidenceType } from '@prisma/client';
import { OcrService } from './ocr.service';
import { SyntheticInstitutionProvider } from './providers';
import { matchIdentity } from './matching';
import { decryptStudentIdentifier, decryptExtractedFields, encryptExtractedFields, encryptStudentIdentifier } from './sensitive-fields';

const SAFE_REASONS = new Set(['INVALID_EVIDENCE','DUPLICATE_STUDENT_IDENTIFIER','IDENTITY_MISMATCH','INSTITUTION_MISMATCH','DEPARTMENT_MISMATCH','INACTIVE_OR_GRADUATED','DOCUMENT_UNREADABLE','OTHER_DOCUMENTATION_REQUIRED']);
const RETRY_MAX = 4;

@Injectable()
export class MembershipVerificationService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private active = false;
  private lastRetentionSweep = 0;
  constructor(private readonly prisma: PrismaService, private readonly storage: PrivateEvidenceStorage, private readonly ocr: OcrService, private readonly synthetic: SyntheticInstitutionProvider) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.VERIFICATION_WORKER_ENABLED === 'false') return;
    this.timer = setInterval(() => { void this.runOne().catch(() => undefined); if (Date.now() - this.lastRetentionSweep > 24 * 60 * 60_000) { this.lastRetentionSweep = Date.now(); void this.purgeExpiredEvidence().catch(() => undefined); } }, 3000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async operationalHealth() {
    const grouped = await (this.prisma as any).verificationJob.groupBy({ by: ['status'], _count: { _all: true } });
    const counts: Record<string, number> = {};
    for (const row of grouped) counts[row.status] = row._count._all;
    return { workerEnabled: Boolean(this.timer), queue: { pending: counts.PENDING ?? 0, processing: counts.PROCESSING ?? 0, retryWait: counts.RETRY_WAIT ?? 0, deadLetter: counts.DEAD_LETTER ?? 0, failed: counts.FAILED ?? 0 } };
  }

  async institutions() {
    const rows = await this.prisma.institution.findMany({ where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, shortName: true, departments: { where: { active: true }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true } } } });
    return { items: rows };
  }

  async submit(userId: string, input: { institutionId: string; departmentId?: string; studentId: string; evidenceType: MembershipEvidenceType }, file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Evidence file is required');
    const id = input.studentId.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9/-]{1,99}$/.test(id)) throw new BadRequestException('Student identifier format is invalid');
    const institution = await this.prisma.institution.findFirst({ where: { id: input.institutionId, active: true }, select: { id: true } });
    if (!institution) throw new BadRequestException('Select an active institution');
    if (input.departmentId) {
      const department = await this.prisma.department.findFirst({ where: { id: input.departmentId, institutionId: input.institutionId, active: true }, select: { id: true } });
      if (!department) throw new BadRequestException('Select a department within the chosen institution');
    }
    const stored = await this.storage.put(file);
    try {
      const application = await this.prisma.$transaction(async (tx) => {
        const t = tx as any;
        const profile = await tx.userProfile.findUnique({ where: { userId }, select: { name: true } });
        if (!profile) throw new BadRequestException('Complete your profile before applying');
        const app = await t.membershipApplication.create({ data: { userId, institutionId: input.institutionId, departmentId: input.departmentId || null, studentId: encryptStudentIdentifier(id), status: 'SUBMITTED', evidence: { create: { storageKey: stored.key, contentType: stored.contentType, sizeBytes: stored.sizeBytes, sha256: stored.sha256, evidenceType: input.evidenceType, status: 'SCAN_PENDING' } } }, select: { id: true, status: true, submittedAt: true } });
        await t.verificationJob.create({ data: { applicationId: app.id, attemptKind: 'IDENTITY_AND_MEMBERSHIP', status: 'PENDING' } });
        await tx.notification.create({ data: { userId, title: 'Application received', body: 'Your membership verification application was received. You can track its progress in your account.' } });
        await tx.auditLog.create({ data: { actorId: userId, action: 'MEMBERSHIP_APPLICATION_SUBMITTED', entityType: 'MembershipApplication', entityId: app.id, metadata: { evidenceType: input.evidenceType } } });
        return app;
      });
      return { application };
    } catch (error) {
      await this.storage.remove(stored.key);
      if ((error as { code?: string })?.code === 'P2002') throw new ConflictException('An open application already exists for this institution');
      throw error;
    }
  }

  async studentNotifications(userId: string) {
    const rows = await this.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, title: true, body: true, createdAt: true, readAt: true } });
    return { items: rows };
  }

  async markNotificationRead(userId: string, id: string) {
    const result = await this.prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
    return { updated: result.count === 1 };
  }

  async studentApplications(userId: string) {
    const t = this.prisma as any;
    const apps = await t.membershipApplication.findMany({ where: { userId }, orderBy: { lastSubmittedAt: 'desc' }, include: { institution: { select: { name: true } }, department: { select: { name: true } }, membership: { select: { status: true, verifiedAt: true } }, evidence: { select: { id: true, evidenceType: true, status: true, uploadedAt: true, deletedAt: true } }, attempts: { select: { sourceKind: true, outcome: true, reasonCodes: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 12 } } });
    return { items: apps.map((a: any) => ({ id: a.id, status: a.status, submittedAt: a.submittedAt, lastSubmittedAt: a.lastSubmittedAt, institution: a.institution, department: a.department, membership: a.membership ? { status: a.membership.status, verifiedAt: a.membership.verifiedAt } : null, evidence: a.evidence, verificationHistory: a.attempts.map((x: any) => ({ source: x.sourceKind === 'ADMIN_REVIEW' ? 'manual_review' : x.sourceKind === 'DOCUMENT_OCR' ? 'document_assistance' : 'institutional_source', outcome: x.outcome, reasonCodes: x.reasonCodes, at: x.createdAt })) })) };
  }

  async resubmit(userId: string, appId: string, input: { studentId: string; evidenceType: MembershipEvidenceType }, file: Express.Multer.File) {
    const t = this.prisma as any;
    const app = await t.membershipApplication.findFirst({ where: { id: appId, userId } });
    if (!app) throw new NotFoundException('Application not found');
    if (app.status !== 'NEEDS_RESUBMISSION') throw new ConflictException('This application is not awaiting resubmission');
    if (!file) throw new BadRequestException('Replacement evidence file is required');
    if (!/^[A-Za-z0-9][A-Za-z0-9/-]{1,99}$/.test(input.studentId.trim())) throw new BadRequestException('Student identifier format is invalid');
    const stored = await this.storage.put(file);
    try {
      await this.prisma.$transaction(async (tx) => {
        const db = tx as any;
        // Take an exclusive row lock before checking the status again. The
        // outer check is only an early rejection; this guarded update is the
        // real admission check and serializes concurrent resubmissions.
        await db.$queryRaw`SELECT id FROM "MembershipApplication" WHERE id = ${appId}::uuid FOR UPDATE`;
        const changed = await db.membershipApplication.updateMany({
          where: { id: appId, userId, status: 'NEEDS_RESUBMISSION' },
          data: {
            studentId: encryptStudentIdentifier(input.studentId.trim()),
            status: 'SUBMITTED',
            submissionCount: { increment: 1 },
            lastSubmittedAt: new Date(),
            membershipId: null,
            decidedAt: null,
            decidedById: null,
          },
        });
        if (!changed.count) throw new ConflictException('Application changed while replacement evidence was uploading');
        await db.applicationEvidence.create({ data: { applicationId: appId, storageKey: stored.key, contentType: stored.contentType, sizeBytes: stored.sizeBytes, sha256: stored.sha256, evidenceType: input.evidenceType, status: 'SCAN_PENDING' } });

        // Preserve the active-job invariant (VerificationJob_active_unique) while
        // never discarding a job that may currently be processing.
        // 1) Reuse any PENDING/RETRY_WAIT slot for the new submission.
        // 2) If a PROCESSING job exists, keep it (it reads latest evidence/app
        //    state at execution time and the worker re-queues it when it detects a
        //    newer submission). 3) Otherwise create a new PENDING job, tolerating a
        //    concurrent creator via the unique constraint.
        const reset = await db.verificationJob.updateMany({
          where: { applicationId: appId, attemptKind: 'IDENTITY_AND_MEMBERSHIP', status: { in: ['PENDING', 'RETRY_WAIT'] } },
          data: { status: 'PENDING', runAfter: new Date(), leaseUntil: null, lastError: null, attempts: 0 },
        });
        if (!reset.count) {
          const processing = await db.verificationJob.findFirst({ where: { applicationId: appId, attemptKind: 'IDENTITY_AND_MEMBERSHIP', status: 'PROCESSING' }, select: { id: true } });
          if (!processing) {
            try {
              await db.verificationJob.create({ data: { applicationId: appId, attemptKind: 'IDENTITY_AND_MEMBERSHIP', status: 'PENDING' } });
            } catch (error) {
              if ((error as { code?: string })?.code !== 'P2002') throw error;
              const active = await db.verificationJob.findFirst({ where: { applicationId: appId, attemptKind: 'IDENTITY_AND_MEMBERSHIP', status: { in: ['PENDING', 'PROCESSING', 'RETRY_WAIT'] } }, select: { id: true, status: true } });
              if (!active) throw error;
              if (active.status !== 'PROCESSING') {
                await db.verificationJob.updateMany({ where: { id: active.id, status: { in: ['PENDING', 'RETRY_WAIT'] } }, data: { status: 'PENDING', runAfter: new Date(), leaseUntil: null, lastError: null, attempts: 0 } });
              }
            }
          }
        }

        await tx.notification.create({ data: { userId, title: 'Resubmission received', body: 'Your replacement evidence was received and will be reviewed.' } });
        await tx.auditLog.create({ data: { actorId: userId, action: 'MEMBERSHIP_APPLICATION_RESUBMITTED', entityType: 'MembershipApplication', entityId: appId, metadata: { evidenceType: input.evidenceType } } });
      });
    } catch (e) {
      await this.storage.remove(stored.key);
      if ((e as { code?: string })?.code === 'P2002') throw new ConflictException('Application changed during resubmission');
      throw e;
    }
    return { application: { id: appId, status: 'SUBMITTED' } };
  }

  async withdraw(userId: string, appId: string) {
    const t = this.prisma as any;
    const changed = await t.membershipApplication.updateMany({ where: { id: appId, userId, status: { in: ['SUBMITTED','PROCESSING','NEEDS_RESUBMISSION','REVIEW_REQUIRED'] } }, data: { status: 'WITHDRAWN' } });
    if (!changed.count) throw new ConflictException('Application is not open or does not exist');
    await t.verificationJob.updateMany({ where: { applicationId: appId, status: { in: ['PENDING','RETRY_WAIT'] } }, data: { status: 'CANCELLED', leaseUntil: null } });
    await this.prisma.auditLog.create({ data: { actorId: userId, action: 'MEMBERSHIP_APPLICATION_WITHDRAWN', entityType: 'MembershipApplication', entityId: appId } });
    return { application: { id: appId, status: 'WITHDRAWN' } };
  }

  async getStudentEvidence(userId: string, evidenceId: string) {
    const row = await (this.prisma as any).applicationEvidence.findFirst({ where: { id: evidenceId, application: { userId } } });
    if (!row || row.deletedAt || row.status === 'DELETED') throw new NotFoundException('Evidence not found');
    return { bytes: await this.storage.get(row.storageKey, row.sha256, row.sizeBytes), contentType: row.contentType };
  }

  async listReviewQueue(actorId: string, status = 'REVIEW_REQUIRED') {
    const t = this.prisma as any;
    const scopes = await t.institutionAdminScope.findMany({ where: { userId: actorId }, select: { institutionId: true } });
    const institutionIds = scopes.map((x: any) => x.institutionId);
    if (!institutionIds.length) throw new ForbiddenException('No institution review scope is assigned');
    const allowedStatuses = ['ALL','SUBMITTED','PROCESSING','REVIEW_REQUIRED','NEEDS_RESUBMISSION','APPROVED','REJECTED','WITHDRAWN'];
    if (status && !allowedStatuses.includes(status)) throw new BadRequestException('Unsupported application status filter');
    const rows = await t.membershipApplication.findMany({ where: { institutionId: { in: institutionIds }, status: status === 'ALL' ? undefined : status }, orderBy: { submittedAt: 'asc' }, include: { institution: { select: { id: true, name: true } }, department: { select: { id: true, name: true } }, user: { select: { id: true, email: true, profile: { select: { name: true } } } } } });
    return { items: rows.map((a: any) => ({ id: a.id, status: a.status, submittedAt: a.submittedAt, student: { userId: a.user.id, name: a.user.profile?.name || 'Student', email: a.user.email }, institution: a.institution, department: a.department })) };
  }

  async reviewDetail(actorId: string, appId: string) {
    const t = this.prisma as any;
    const app = await t.membershipApplication.findUnique({ where: { id: appId }, include: { institution: true, department: true, user: { select: { id: true, email: true, profile: { select: { name: true } } } }, evidence: { select: { id: true, evidenceType: true, status: true, uploadedAt: true, contentType: true, sizeBytes: true } }, attempts: { orderBy: { createdAt: 'asc' } }, jobs: { orderBy: { createdAt: 'desc' }, select: { id: true, attemptKind: true, status: true, attempts: true, runAfter: true, leaseUntil: true, lastError: true, updatedAt: true } } } });
    if (!app) throw new NotFoundException('Application not found');
    await this.requireScope(actorId, app.institutionId);
    const reviewerHistory = await this.prisma.auditLog.findMany({ where: { entityType: 'MembershipApplication', entityId: appId }, orderBy: { createdAt: 'asc' }, select: { action: true, actorId: true, metadata: true, createdAt: true, actor: { select: { id: true, email: true, profile: { select: { name: true } } } } } });
    return { application: { id: app.id, status: app.status, submittedAt: app.submittedAt, studentId: decryptStudentIdentifier(app.studentId), student: { userId: app.user.id, email: app.user.email, name: app.user.profile?.name ?? 'Student' }, institution: app.institution, department: app.department, evidence: app.evidence, jobs: app.jobs, verificationHistory: app.attempts.map((x: any) => ({ sourceKind: x.sourceKind, sourceRef: x.sourceRef, outcome: x.outcome, reasonCodes: x.reasonCodes, extractedFields: decryptExtractedFields(x.extractedFields), policyVersion: x.policyVersion, createdAt: x.createdAt })), reviewerHistory: reviewerHistory.map(x => ({ action: x.action, actorId: x.actorId, actorName: x.actor?.profile?.name ?? x.actor?.email ?? 'System', metadata: x.metadata, at: x.createdAt })) } };
  }

  async getAdminEvidence(actorId: string, evidenceId: string) {
    const row = await (this.prisma as any).applicationEvidence.findUnique({ where: { id: evidenceId }, include: { application: { select: { institutionId: true } } } });
    if (!row || row.deletedAt || row.status === 'DELETED') throw new NotFoundException('Evidence not found');
    await this.requireScope(actorId, row.application.institutionId);
    return { bytes: await this.storage.get(row.storageKey, row.sha256, row.sizeBytes), contentType: row.contentType };
  }

  async decide(actorId: string, appId: string, decision: 'APPROVE'|'REJECT'|'RESUBMIT', reasonCode: string) {
    const t = this.prisma as any;
    const app = await t.membershipApplication.findUnique({ where: { id: appId }, include: { evidence: { where: { status: { not: 'DELETED' } }, orderBy: { uploadedAt: 'desc' }, take: 1 } } });
    if (!app) throw new NotFoundException('Application not found');
    await this.requireScope(actorId, app.institutionId);
    if (!['SUBMITTED','PROCESSING','REVIEW_REQUIRED'].includes(app.status)) throw new ConflictException('Application is not available for a decision');
    if (!SAFE_REASONS.has(reasonCode)) throw new BadRequestException('Choose a supported decision reason');
    if (decision === 'APPROVE') {
      const profile = await this.prisma.userProfile.findUnique({ where: { userId: app.userId }, select: { name: true } });
      if (!profile) throw new ConflictException('Student profile is incomplete');
    }
    const now = new Date();
    try {
      await this.prisma.$transaction(async (tx) => {
        const db = tx as any;
        let membershipId: string | null = null;
        let membershipChanged = false;
        if (decision === 'APPROVE') {
          const institution = await tx.institution.findUnique({ where: { id: app.institutionId }, select: { active: true } });
          if (!institution?.active) throw new ConflictException('Membership cannot be approved for an inactive institution');
          if (app.departmentId) {
            const department = await tx.department.findFirst({ where: { id: app.departmentId, institutionId: app.institutionId, active: true }, select: { id: true } });
            if (!department) throw new ConflictException('Selected department is no longer active');
          }
          const current = await tx.institutionMembership.findFirst({ where: { userId: app.userId, institutionId: app.institutionId, isCurrent: true } });
          if (current?.status === 'VERIFIED') {
            if (current.departmentId !== app.departmentId) throw new ConflictException('Existing verified membership belongs to another department');
            membershipId = current.id;
          } else if (current?.status === 'PENDING') {
            const updated = await tx.institutionMembership.updateMany({ where: { id: current.id, status: 'PENDING', isCurrent: true }, data: { departmentId: app.departmentId, status: 'VERIFIED', evidenceType: app.evidence[0]?.evidenceType ?? current.evidenceType, evidenceNote: 'Approved through Stage 2B application review', verifiedAt: now, verifiedById: actorId } });
            if (!updated.count) throw new ConflictException('Membership changed during approval');
            membershipChanged = true;
            membershipId = current.id;
          } else if (current) {
            throw new ConflictException('A current membership already exists in a state that cannot be approved');
          } else {
            // Preserve the Stage 2A lifecycle: create a valid PENDING row, then
            // transition it with the same verified fields/check-constraint semantics.
            const pending = await tx.institutionMembership.create({ data: { userId: app.userId, institutionId: app.institutionId, departmentId: app.departmentId, status: 'PENDING', evidenceType: app.evidence[0]?.evidenceType ?? null, isCurrent: true } });
            const changed = await tx.institutionMembership.updateMany({ where: { id: pending.id, status: 'PENDING', isCurrent: true }, data: { status: 'VERIFIED', evidenceNote: 'Approved through Stage 2B application review', verifiedAt: now, verifiedById: actorId } });
            if (!changed.count) throw new ConflictException('Membership changed during approval');
            membershipChanged = true;
            membershipId = pending.id;
          }
          await tx.auditLog.create({ data: { actorId, action: membershipChanged ? 'MEMBERSHIP_APPROVE' : 'MEMBERSHIP_APPLICATION_LINK_EXISTING_MEMBERSHIP', entityType: 'InstitutionMembership', entityId: membershipId!, metadata: { applicationId: appId, decision: 'APPROVED', reasonCode, departmentId: app.departmentId } } });
        }
        const status = decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'NEEDS_RESUBMISSION';
        const changed = await db.membershipApplication.updateMany({ where: { id: appId, status: app.status }, data: { status, membershipId, decidedAt: now, decidedById: actorId } });
        if (!changed.count) throw new ConflictException('Application changed during review');
        const decisionAttemptNo = await db.verificationAttempt.count({ where: { applicationId: appId } }) + 1;
        await db.verificationAttempt.create({ data: { applicationId: appId, sourceKind: 'ADMIN_REVIEW', outcome: decision === 'APPROVE' ? 'MATCH' : decision === 'REJECT' ? 'NO_MATCH' : 'INCONCLUSIVE', reasonCodes: [reasonCode], attemptNo: decisionAttemptNo, policyVersion: 'manual-review-v1', startedAt: now, completedAt: now, extractedFields: { decision, reasonCode } } });
        await tx.auditLog.create({ data: { actorId, action: `MEMBERSHIP_APPLICATION_${status}`, entityType: 'MembershipApplication', entityId: appId, metadata: { reasonCode, membershipId } } });
        await tx.notification.create({ data: { userId: app.userId, title: decision === 'APPROVE' ? 'Membership verified' : decision === 'REJECT' ? 'Application decision' : 'Action needed', body: decision === 'APPROVE' ? 'Your institutional membership has been verified.' : decision === 'REJECT' ? `Your application was not approved. Reason: ${reasonCode}.` : `Please submit replacement evidence. Reason: ${reasonCode}.` } });
      });
    } catch (e) { if ((e as any)?.code === 'P2002') throw new ConflictException('A current membership already exists for this institution'); throw e; }
    return this.reviewDetail(actorId, appId);
  }

  async purgeExpiredEvidence() {
    const retentionDays = Math.min(3650, Math.max(30, Number(process.env.EVIDENCE_RETENTION_DAYS || 365)));
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60_000);
    const t = this.prisma as any;
    const expired = await t.applicationEvidence.findMany({ where: { deletedAt: null, application: { status: { in: ['APPROVED','REJECTED','WITHDRAWN'] }, updatedAt: { lt: cutoff } } }, take: 100, orderBy: { uploadedAt: 'asc' }, select: { id: true, storageKey: true } });
    let removed = 0;
    for (const row of expired) {
      try {
        await this.storage.remove(row.storageKey);
        await this.prisma.$transaction(async (tx) => {
          await (tx as any).applicationEvidence.update({ where: { id: row.id }, data: { status: 'DELETED', deletedAt: new Date() } });
          await tx.auditLog.create({ data: { action: 'EVIDENCE_PURGED', entityType: 'ApplicationEvidence', entityId: row.id, metadata: { retentionSweep: true } } });
        });
        removed++;
      }
      catch { /* Keep the metadata and retry at the next retention sweep. */ }
    }
    return { removed };
  }

  async recoverJobs(actorId: string, appId: string) {
    const t = this.prisma as any;
    const app = await t.membershipApplication.findUnique({ where: { id: appId }, select: { institutionId: true } });
    if (!app) throw new NotFoundException('Application not found');
    await this.requireScope(actorId, app.institutionId);
    const result = await t.verificationJob.updateMany({ where: { applicationId: appId, status: { in: ['DEAD_LETTER','FAILED'] } }, data: { status: 'PENDING', attempts: 0, runAfter: new Date(), leaseUntil: null, lastError: null } });
    return { recovered: result.count };
  }

  private async requireScope(actorId: string, institutionId: string) {
    const scope = await (this.prisma as any).institutionAdminScope.findUnique({ where: { userId_institutionId: { userId: actorId, institutionId } }, select: { id: true } });
    if (!scope) throw new ForbiddenException('You are not authorized to review this institution');
  }

  /** One leased job per tick; conditional updates and DB uniqueness make duplicate workers safe. */
  async runOne(): Promise<boolean> {
    if (this.active) return false; this.active = true;
    try {
      const t = this.prisma as any;
      const candidate = await t.verificationJob.findFirst({ where: { OR: [{ status: { in: ['PENDING','RETRY_WAIT'] }, runAfter: { lte: new Date() } }, { status: 'PROCESSING', leaseUntil: { lt: new Date() } }] }, orderBy: { createdAt: 'asc' }, select: { id: true, attempts: true } });
      if (!candidate) return false;
      const claimed = await t.verificationJob.updateMany({ where: { id: candidate.id, OR: [{ status: { in: ['PENDING','RETRY_WAIT'] } }, { status: 'PROCESSING', leaseUntil: { lt: new Date() } }] }, data: { status: 'PROCESSING', leaseUntil: new Date(Date.now() + 60_000), attempts: { increment: 1 } } });
      if (!claimed.count) return false;
      try {
        await this.processJob(candidate.id);
        // processJob may re-queue the same active job when a resubmission arrived
        // mid-processing; only mark COMPLETED when it is still the same lease.
        await t.verificationJob.updateMany({ where: { id: candidate.id, status: 'PROCESSING' }, data: { status: 'COMPLETED', leaseUntil: null, lastError: null } });
      }
      catch {
        const next = candidate.attempts + 1;
        const job = await t.verificationJob.findUnique({ where: { id: candidate.id }, select: { applicationId: true, application: { select: { institutionId: true } } } });
        const config = job?.application ? await t.institutionalProviderConfig.findFirst({ where: { institutionId: job.application.institutionId, enabled: true, authorized: true }, select: { maxRetries: true } }) : null;
        const exhausted = next >= Math.min(RETRY_MAX, (config?.maxRetries ?? 3) + 1);
        await t.verificationJob.update({ where: { id: candidate.id }, data: { status: exhausted ? 'DEAD_LETTER' : 'RETRY_WAIT', runAfter: new Date(Date.now() + Math.min(60 * 60_000, 5000 * 2 ** next)), leaseUntil: null, lastError: 'Verification processing failed' } });
        if (exhausted && job) {
          const queued = await t.membershipApplication.updateMany({ where: { id: job.applicationId, status: { in: ['SUBMITTED','PROCESSING'] } }, data: { status: 'REVIEW_REQUIRED' } });
          if (queued.count) { const app = await t.membershipApplication.findUnique({ where: { id: job.applicationId }, select: { userId: true } }); if (app) await this.prisma.notification.create({ data: { userId: app.userId, title: 'Manual review required', body: 'Automated verification could not complete. Your application is queued for authorized manual review.' } }); }
        }
      }
      return true;
    } finally { this.active = false; }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try { return await Promise.race([promise, new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error('Provider timeout')), timeoutMs); timer.unref(); })]); }
    finally { if (timer) clearTimeout(timer); }
  }

  private async processJob(jobId: string) {
    const t = this.prisma as any;
    const job = await t.verificationJob.findUnique({ where: { id: jobId }, include: { application: { include: { institution: true, department: true, user: { include: { profile: true } }, evidence: { where: { status: { not: 'DELETED' } }, orderBy: { uploadedAt: 'desc' }, take: 1 } } } } });
    if (!job?.application) throw new Error('application unavailable');
    const app = job.application;
    if (!['SUBMITTED','PROCESSING','REVIEW_REQUIRED'].includes(app.status)) {
      await t.verificationJob.updateMany({ where: { id: jobId, status: 'PROCESSING' }, data: { status: 'CANCELLED', leaseUntil: null } });
      return;
    }
    const latestSubmittedAt = new Date(app.lastSubmittedAt).getTime();
    const evidence = app.evidence[0]; const now = new Date();
    const studentId = decryptStudentIdentifier(app.studentId);
    const sequenceStart = await t.verificationAttempt.count({ where: { applicationId: app.id } }) + 1;
    await t.membershipApplication.updateMany({ where: { id: app.id, status: { in: ['SUBMITTED','PROCESSING'] } }, data: { status: 'PROCESSING' } });
    let ocr: any = { supported: false, readable: false, confidence: 0, fields: {}, reasonCodes: ['EVIDENCE_MISSING'] };
    if (evidence) {
      const bytes = await this.storage.get(evidence.storageKey);
      ocr = await this.ocr.extract(bytes, evidence.contentType);
      await t.applicationEvidence.update({ where: { id: evidence.id }, data: { status: ocr.readable ? 'EXTRACTED' : 'EXTRACTION_FAILED' } });
    }
    const extracted = ocr.fields || {};
    const mismatches: string[] = [];
    if (extracted.studentId && extracted.studentId.replace(/\s/g,'').toLowerCase() !== studentId.replace(/\s/g,'').toLowerCase()) mismatches.push('OCR_STUDENT_ID_MISMATCH');
    if (extracted.name && app.user.profile?.name && extracted.name.toLowerCase() !== app.user.profile.name.toLowerCase()) mismatches.push('OCR_NAME_MISMATCH');
    if (extracted.institution && !extracted.institution.toLowerCase().includes(app.institution.name.toLowerCase())) mismatches.push('OCR_INSTITUTION_MISMATCH');
    if (extracted.department && app.department?.name && !extracted.department.toLowerCase().includes(app.department.name.toLowerCase())) mismatches.push('OCR_DEPARTMENT_MISMATCH');
    await t.verificationAttempt.create({ data: { applicationId: app.id, sourceKind: 'DOCUMENT_OCR', outcome: ocr.readable ? (mismatches.length ? 'INCONCLUSIVE' : 'SKIPPED') : 'INVALID_EVIDENCE', reasonCodes: [...ocr.reasonCodes, ...mismatches], extractedFields: { fields: encryptExtractedFields(extracted), fieldConfidence: ocr.fieldConfidence, confidence: ocr.confidence, confidenceType: 'tesseract_tsv_word_confidence', readable: ocr.readable }, attemptNo: sequenceStart, policyVersion: 'ocr-assistance-v1', startedAt: now, completedAt: new Date() } });

    const config = await t.institutionalProviderConfig.findFirst({ where: { institutionId: app.institutionId, enabled: true, authorized: true } });
    if (config?.providerKey === this.synthetic.key && process.env.NODE_ENV !== 'production') {
      const result = await this.withTimeout(this.synthetic.lookup({ applicationId: app.id, identity: { studentId, name: app.user.profile?.name || '', institution: app.institution.name, department: app.department?.name }, idempotencyKey: job.id, timeoutMs: config.timeoutMs }), config.timeoutMs);
      const comparison = matchIdentity({ studentId, name: app.user.profile?.name || '', institution: app.institution.name, department: app.department?.name }, result.records);
      await t.verificationAttempt.create({ data: { applicationId: app.id, sourceKind: 'INSTITUTIONAL_API', sourceRef: result.sourceRef, outcome: result.records.length ? (comparison.disposition === 'EXACT' ? 'MATCH' : 'INCONCLUSIVE') : 'NO_MATCH', reasonCodes: [...result.reasonCodes, ...comparison.reasonCodes], extractedFields: { synthetic: true, candidateCount: result.records.length, disposition: comparison.disposition, score: comparison.score }, attemptNo: sequenceStart + 1, policyVersion: result.policyVersion, startedAt: now, completedAt: new Date() } });
      // A synthetic match is explicitly non-authoritative and never changes the application to approved.
      await t.membershipApplication.updateMany({ where: { id: app.id, status: 'PROCESSING' }, data: { status: 'REVIEW_REQUIRED' } });
    } else {
      await t.verificationAttempt.create({ data: { applicationId: app.id, sourceKind: 'INSTITUTIONAL_API', outcome: 'SOURCE_UNAVAILABLE', reasonCodes: ['AUTHORIZED_INSTITUTIONAL_SOURCE_NOT_CONFIGURED'], attemptNo: sequenceStart + 1, policyVersion: config?.policyVersion || 'manual-fallback-v1', startedAt: now, completedAt: new Date() } });
      const queued = await t.membershipApplication.updateMany({ where: { id: app.id, status: 'PROCESSING' }, data: { status: 'REVIEW_REQUIRED' } });
      if (queued.count) await this.prisma.notification.create({ data: { userId: app.userId, title: 'Manual review required', body: 'An authorized institutional data source is unavailable. Your application has been routed to an administrator for manual review.' } });
    }
    await this.prisma.auditLog.create({ data: { action: 'MEMBERSHIP_VERIFICATION_PROCESSED', entityType: 'MembershipApplication', entityId: app.id, metadata: { ocrReadable: Boolean(ocr.readable), syntheticProvider: config?.providerKey === 'synthetic' } } });

    // If the student resubmitted while this job was processing, the app is back
    // to SUBMITTED with newer evidence. Re-queue this same active job (do not
    // mark COMPLETED) so the new submission is processed; no duplicate active job.
    const latest = await t.membershipApplication.findUnique({ where: { id: app.id }, select: { status: true, lastSubmittedAt: true } });
    if (latest?.status === 'SUBMITTED' && new Date(latest.lastSubmittedAt).getTime() > latestSubmittedAt) {
      await t.verificationJob.updateMany({ where: { id: jobId, status: 'PROCESSING' }, data: { status: 'PENDING', runAfter: new Date(), leaseUntil: null, lastError: null } });
    }
  }
}
