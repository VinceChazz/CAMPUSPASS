-- Preserve membership history by preventing deletion of referenced users,
-- institutions or membership actors.
ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_userId_fkey";
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_institutionId_fkey";
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "Institution"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_verifiedById_fkey";
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_verifiedById_fkey"
  FOREIGN KEY ("verifiedById") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_rejectedById_fkey";
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_rejectedById_fkey"
  FOREIGN KEY ("rejectedById") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InstitutionMembership"
  DROP CONSTRAINT "InstitutionMembership_revokedById_fkey";
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_revokedById_fkey"
  FOREIGN KEY ("revokedById") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Validate VFSTR metadata without overwriting conflicting Institution data.
DO $$
DECLARE
  vfstr_count INTEGER;
BEGIN
  SELECT count(*) INTO vfstr_count
  FROM "Institution"
  WHERE "code" = 'VFSTR';

  IF vfstr_count <> 1 THEN
    RAISE EXCEPTION 'VFSTR metadata validation aborted: expected exactly one Institution with code VFSTR';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "Institution"
    WHERE "code" = 'VFSTR'
      AND (
        "name" IS DISTINCT FROM 'Vignan''s Foundation for Science, Technology & Research'
        OR "shortName" IS DISTINCT FROM 'VFSTR'
        OR "institutionType" IS DISTINCT FROM 'Deemed-to-be University'
        OR "location" IS DISTINCT FROM 'Vadlamudi, Guntur, Andhra Pradesh, India'
        OR "active" IS DISTINCT FROM true
      )
  ) THEN
    RAISE EXCEPTION 'VFSTR metadata validation aborted: conflicting Institution metadata';
  END IF;
END;
$$;
