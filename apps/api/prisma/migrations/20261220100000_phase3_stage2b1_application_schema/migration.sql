-- Phase 3 Stage 2B.1: student membership application and evidence schema.
--
-- Additive only: five new enums, four new tables, their indexes and their
-- foreign keys, plus one new unique index on the existing
-- InstitutionMembership table (the composite foreign-key target below).
-- No existing table, enum, constraint, index or row is modified or
-- removed, and no historical migration is edited. The new tables are
-- created empty, so the composite department foreign key needs no data
-- preflight (unlike the Stage 2A integrity migration, which guarded rows
-- that already existed).

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('SUBMITTED', 'PROCESSING', 'NEEDS_RESUBMISSION', 'REVIEW_REQUIRED', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "EvidenceStatus" AS ENUM ('UPLOADED', 'SCAN_PENDING', 'SCAN_FAILED', 'READY', 'EXTRACTED', 'EXTRACTION_FAILED', 'DELETED');

-- CreateEnum
CREATE TYPE "VerificationSourceKind" AS ENUM ('INSTITUTIONAL_API', 'ROSTER_IMPORT', 'DOCUMENT_OCR', 'DOCUMENT_QR', 'ADMIN_REVIEW');

-- CreateEnum
CREATE TYPE "VerificationOutcome" AS ENUM ('MATCH', 'NO_MATCH', 'INCONCLUSIVE', 'SOURCE_UNAVAILABLE', 'INVALID_EVIDENCE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "VerificationJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'RETRY_WAIT', 'FAILED', 'DEAD_LETTER', 'CANCELLED');

-- CreateTable
CREATE TABLE "MembershipApplication" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "departmentId" UUID,
    "studentId" TEXT NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submissionCount" INTEGER NOT NULL DEFAULT 1,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSubmittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "membershipId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MembershipApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationEvidence" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "applicationId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "evidenceType" "MembershipEvidenceType" NOT NULL,
    "status" "EvidenceStatus" NOT NULL DEFAULT 'UPLOADED',
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationAttempt" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "applicationId" UUID NOT NULL,
    "sourceKind" "VerificationSourceKind" NOT NULL,
    "sourceRef" TEXT,
    "outcome" "VerificationOutcome" NOT NULL,
    "reasonCodes" TEXT[],
    "extractedFields" JSONB,
    "attemptNo" INTEGER NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationJob" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "applicationId" UUID NOT NULL,
    "attemptKind" TEXT NOT NULL,
    "status" "VerificationJobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MembershipApplication_userId_institutionId_status_idx" ON "MembershipApplication"("userId", "institutionId", "status");

-- CreateIndex
CREATE INDEX "MembershipApplication_status_submittedAt_idx" ON "MembershipApplication"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "MembershipApplication_institutionId_status_idx" ON "MembershipApplication"("institutionId", "status");

-- CreateIndex
CREATE INDEX "MembershipApplication_departmentId_institutionId_idx" ON "MembershipApplication"("departmentId", "institutionId");

-- CreateIndex
CREATE INDEX "ApplicationEvidence_applicationId_idx" ON "ApplicationEvidence"("applicationId");

-- CreateIndex
CREATE INDEX "ApplicationEvidence_status_idx" ON "ApplicationEvidence"("status");

-- CreateIndex
CREATE INDEX "VerificationAttempt_applicationId_createdAt_idx" ON "VerificationAttempt"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationJob_applicationId_idx" ON "VerificationJob"("applicationId");

-- CreateIndex
CREATE INDEX "VerificationJob_status_runAfter_idx" ON "VerificationJob"("status", "runAfter");

-- Composite unique key on the existing InstitutionMembership table. It is
-- the exact foreign-key target that ties a linked membership to the same
-- user and institution as the application, and it is additive only: the
-- primary key on ("id") and every Stage 2A constraint remain untouched.
CREATE UNIQUE INDEX "InstitutionMembership_id_userId_institutionId_key"
  ON "InstitutionMembership"("id", "userId", "institutionId");

-- One-to-one application-to-membership linkage: at most one application may
-- reference a given membership. PostgreSQL treats NULLs as distinct by
-- default (no NULLS NOT DISTINCT), so any number of unlinked applications
-- with membershipId = NULL remains valid.
CREATE UNIQUE INDEX "MembershipApplication_membershipId_userId_institutionId_key"
  ON "MembershipApplication"("membershipId", "userId", "institutionId");

-- At most one simultaneously open application per user and institution.
-- Terminal statuses (APPROVED, REJECTED, WITHDRAWN) are excluded, so a
-- finished application never blocks a later re-application and history is
-- never overwritten. Partial indexes are not expressible in schema.prisma,
-- matching the InstitutionMembership_current_unique precedent.
CREATE UNIQUE INDEX "MembershipApplication_open_unique"
  ON "MembershipApplication"("userId", "institutionId")
  WHERE "status" IN ('SUBMITTED', 'PROCESSING', 'NEEDS_RESUBMISSION', 'REVIEW_REQUIRED');

-- At most one active job per application and job kind. Active means the job
-- will still run: PENDING, PROCESSING or RETRY_WAIT. Terminal job states
-- (COMPLETED, FAILED, DEAD_LETTER, CANCELLED) allow a new job to be enqueued.
CREATE UNIQUE INDEX "VerificationJob_active_unique"
  ON "VerificationJob"("applicationId", "attemptKind")
  WHERE "status" IN ('PENDING', 'PROCESSING', 'RETRY_WAIT');

-- AddForeignKey
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_departmentId_institutionId_fkey" FOREIGN KEY ("departmentId", "institutionId") REFERENCES "Department"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_membershipId_userId_institutionId_fkey" FOREIGN KEY ("membershipId", "userId", "institutionId") REFERENCES "InstitutionMembership"("id", "userId", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationEvidence" ADD CONSTRAINT "ApplicationEvidence_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "MembershipApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationAttempt" ADD CONSTRAINT "VerificationAttempt_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "MembershipApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationJob" ADD CONSTRAINT "VerificationJob_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "MembershipApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
