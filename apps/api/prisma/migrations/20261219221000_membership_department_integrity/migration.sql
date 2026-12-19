-- Check for legacy data that would violate the new constraints before making
-- any schema changes. Abort without rewriting or deleting any existing data.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "InstitutionMembership" m
    JOIN "Department" d ON d."id" = m."departmentId"
    WHERE m."institutionId" <> d."institutionId"
  ) THEN
    RAISE EXCEPTION 'Department integrity migration aborted: membership references a department in another institution';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "Department"
    WHERE "code" <> upper("code") OR "code" <> btrim("code")
  ) THEN
    RAISE EXCEPTION 'Department code integrity migration aborted: non-canonical code exists';
  END IF;
END;
$$;

-- A referenced department must belong to the same institution as the
-- membership. Nullable departmentId preserves institution-wide memberships.
CREATE UNIQUE INDEX "Department_id_institutionId_key"
  ON "Department"("id", "institutionId");

ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_departmentId_fkey";
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_departmentId_institutionId_fkey"
  FOREIGN KEY ("departmentId", "institutionId")
  REFERENCES "Department"("id", "institutionId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- API writes already canonicalize codes to uppercase. Canonical uppercase
-- identifiers make the normal composite unique index case-insensitive in
-- practice, including for direct database writes.
ALTER TABLE "Department"
  ADD CONSTRAINT "Department_code_canonical_check"
  CHECK ("code" = upper("code") AND "code" = btrim("code"));

-- Preserve the Stage 1 state invariant while enabling separate future
-- suspension/deactivation states. REVOKED remains accepted only for legacy
-- historical records; the API no longer creates it.
ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_state_check";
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
    ("status" IN ('SUSPENDED', 'DEACTIVATED') AND "isCurrent" = false
      AND "revokedAt" IS NOT NULL AND "revokedById" IS NOT NULL
      AND "rejectedAt" IS NULL AND "rejectedById" IS NULL)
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
