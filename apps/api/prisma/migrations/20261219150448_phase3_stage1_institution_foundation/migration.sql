-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "MembershipEvidenceType" AS ENUM ('INSTITUTION_ID', 'STUDENT_ID', 'OFFICIAL_EMAIL', 'ENROLMENT_LETTER', 'OTHER');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "institutionId" UUID;

-- CreateTable
CREATE TABLE "Institution" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "institutionType" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Institution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstitutionMembership" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'PENDING',
    "evidenceType" "MembershipEvidenceType",
    "evidenceReference" TEXT,
    "evidenceNote" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "verifiedById" UUID,
    "rejectedById" UUID,
    "revokedById" UUID,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionMembership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Institution_code_key" ON "Institution"("code");

-- CreateIndex
CREATE INDEX "Institution_active_idx" ON "Institution"("active");

-- CreateIndex
CREATE INDEX "InstitutionMembership_userId_institutionId_status_idx" ON "InstitutionMembership"("userId", "institutionId", "status");

-- CreateIndex
CREATE INDEX "InstitutionMembership_institutionId_status_idx" ON "InstitutionMembership"("institutionId", "status");

-- CreateIndex
CREATE INDEX "InstitutionMembership_expiresAt_idx" ON "InstitutionMembership"("expiresAt");

-- CreateIndex
CREATE INDEX "InstitutionMembership_verifiedById_idx" ON "InstitutionMembership"("verifiedById");

-- CreateIndex
CREATE INDEX "InstitutionMembership_rejectedById_idx" ON "InstitutionMembership"("rejectedById");

-- CreateIndex
CREATE INDEX "InstitutionMembership_revokedById_idx" ON "InstitutionMembership"("revokedById");

-- CreateIndex
CREATE INDEX "Event_institutionId_idx" ON "Event"("institutionId");

-- A membership is current only while PENDING or VERIFIED. Terminal rows become
-- historical records and must not remain eligible.
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_state_check" CHECK (
    ("status" = 'PENDING' AND "isCurrent" = true
      AND "verifiedAt" IS NULL AND "expiresAt" IS NULL
      AND "revokedAt" IS NULL AND "rejectedAt" IS NULL
      AND "verifiedById" IS NULL AND "revokedById" IS NULL AND "rejectedById" IS NULL)
    OR
    ("status" = 'VERIFIED' AND "isCurrent" = true
      AND "verifiedAt" IS NOT NULL AND "verifiedById" IS NOT NULL
      AND "revokedAt" IS NULL AND "rejectedAt" IS NULL
      AND "revokedById" IS NULL AND "rejectedById" IS NULL)
    OR
    ("status" = 'REJECTED' AND "isCurrent" = false
      AND "rejectedAt" IS NOT NULL AND "rejectedById" IS NOT NULL
      AND "verifiedAt" IS NULL AND "verifiedById" IS NULL
      AND "expiresAt" IS NULL AND "revokedAt" IS NULL AND "revokedById" IS NULL)
    OR
    ("status" = 'REVOKED' AND "isCurrent" = false
      AND "revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL
      AND "rejectedAt" IS NULL AND "rejectedById" IS NULL)
    OR
    ("status" = 'EXPIRED' AND "isCurrent" = false
      AND "expiresAt" IS NOT NULL
      AND "verifiedAt" IS NOT NULL AND "verifiedById" IS NOT NULL
      AND "revokedAt" IS NULL AND "revokedById" IS NULL
      AND "rejectedAt" IS NULL AND "rejectedById" IS NULL)
  );

-- The unique index prevents two active PENDING/VERIFIED records. Status,
-- not isCurrent alone, determines which rows are eligible or historical.
CREATE UNIQUE INDEX "InstitutionMembership_current_unique"
  ON "InstitutionMembership"("userId", "institutionId")
  WHERE "isCurrent" = true AND "status" IN ('PENDING', 'VERIFIED');

-- Institution codes are immutable once an Institution is created.
CREATE FUNCTION "prevent_institution_code_update"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD."code" IS DISTINCT FROM NEW."code" THEN
    RAISE EXCEPTION 'Institution code is immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Institution_code_immutable"
BEFORE UPDATE OF "code" ON "Institution"
FOR EACH ROW
EXECUTE FUNCTION "prevent_institution_code_update"();

-- AddForeignKey
ALTER TABLE "InstitutionMembership" ADD CONSTRAINT "InstitutionMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionMembership" ADD CONSTRAINT "InstitutionMembership_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionMembership" ADD CONSTRAINT "InstitutionMembership_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionMembership" ADD CONSTRAINT "InstitutionMembership_rejectedById_fkey" FOREIGN KEY ("rejectedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionMembership" ADD CONSTRAINT "InstitutionMembership_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Create or retrieve the initial VFSTR Institution by its unique stable code.
-- No member rows are created by this migration.
INSERT INTO "Institution"
  ("id", "code", "name", "shortName", "institutionType", "location", "active", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid(), 'VFSTR',
   'Vignan''s Foundation for Science, Technology & Research',
   'VFSTR',
   'Deemed-to-be University',
   'Vadlamudi, Guntur, Andhra Pradesh, India',
   true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

DO $$
DECLARE
  vfstr_id UUID;
  event_row "Event"%ROWTYPE;
BEGIN
  SELECT "id" INTO vfstr_id
  FROM "Institution"
  WHERE "code" = 'VFSTR';

  IF vfstr_id IS NULL THEN
    RAISE EXCEPTION 'VFSTR institution could not be retrieved';
  END IF;

  IF (SELECT count(*) FROM "Event"
      WHERE "id" = '178272f2-6ea7-402d-b2cb-2f42d6b7f912') <> 1 THEN
    RAISE EXCEPTION 'VFSTR event mapping aborted: expected event is missing or ambiguous';
  END IF;

  SELECT * INTO event_row
  FROM "Event"
  WHERE "id" = '178272f2-6ea7-402d-b2cb-2f42d6b7f912';

  IF event_row."slug" IS DISTINCT FROM 'campuspass-test-event'
     OR event_row."title" IS DISTINCT FROM 'CampusPass Test Event'
     OR event_row."status" IS DISTINCT FROM 'PUBLISHED'
     OR event_row."access" IS DISTINCT FROM 'INSTITUTION_ONLY'
     OR event_row."organizerId" IS NOT NULL
     OR event_row."maxCapacity" IS DISTINCT FROM 500 THEN
    RAISE EXCEPTION 'VFSTR event mapping aborted: event snapshot does not match';
  END IF;

  IF event_row."institutionId" IS NOT NULL
     AND event_row."institutionId" IS DISTINCT FROM vfstr_id THEN
    RAISE EXCEPTION 'VFSTR event mapping aborted: conflicting institution association';
  END IF;

  UPDATE "Event"
  SET "institutionId" = vfstr_id
  WHERE "id" = '178272f2-6ea7-402d-b2cb-2f42d6b7f912'
    AND "institutionId" IS NULL;

  IF NOT EXISTS (
    SELECT 1
    FROM "Event"
    WHERE "id" = '178272f2-6ea7-402d-b2cb-2f42d6b7f912'
      AND "institutionId" = vfstr_id
  ) THEN
    RAISE EXCEPTION 'VFSTR event mapping aborted: post-update verification failed';
  END IF;
END;
$$;
