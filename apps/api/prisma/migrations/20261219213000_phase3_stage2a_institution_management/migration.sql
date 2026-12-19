-- Stage 2A: departments are institution-scoped. Memberships may optionally
-- reference a department; existing membership rows remain institution-wide.
CREATE TABLE "Department" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Department_institutionId_code_key"
  ON "Department"("institutionId", "code");
CREATE INDEX "Department_institutionId_active_idx"
  ON "Department"("institutionId", "active");

ALTER TABLE "InstitutionMembership"
  ADD COLUMN "departmentId" UUID;
CREATE INDEX "InstitutionMembership_departmentId_idx"
  ON "InstitutionMembership"("departmentId");

ALTER TABLE "Department"
  ADD CONSTRAINT "Department_institutionId_fkey"
  FOREIGN KEY ("institutionId") REFERENCES "Institution"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InstitutionMembership"
  ADD CONSTRAINT "InstitutionMembership_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
