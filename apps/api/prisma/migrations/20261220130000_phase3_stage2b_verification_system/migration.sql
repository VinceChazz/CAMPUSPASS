-- Phase 3 Stage 2B: authorized provider configuration and institution-scoped review.
-- Additive only. No existing rows or historical migrations are modified.
CREATE TABLE "InstitutionAdminScope" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "userId" UUID NOT NULL,
  "institutionId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InstitutionAdminScope_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InstitutionAdminScope_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstitutionAdminScope_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InstitutionAdminScope_userId_institutionId_key" ON "InstitutionAdminScope"("userId", "institutionId");
CREATE INDEX "InstitutionAdminScope_institutionId_idx" ON "InstitutionAdminScope"("institutionId");

CREATE TABLE "InstitutionalProviderConfig" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" UUID NOT NULL,
  "providerKey" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "authorized" BOOLEAN NOT NULL DEFAULT false,
  "policyVersion" TEXT NOT NULL DEFAULT 'stage2b-v1',
  "timeoutMs" INTEGER NOT NULL DEFAULT 5000,
  "maxRetries" INTEGER NOT NULL DEFAULT 3,
  "configuration" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InstitutionalProviderConfig_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "InstitutionalProviderConfig_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "InstitutionalProviderConfig_timeoutMs_check" CHECK ("timeoutMs" BETWEEN 250 AND 60000),
  CONSTRAINT "InstitutionalProviderConfig_maxRetries_check" CHECK ("maxRetries" BETWEEN 0 AND 10)
);
CREATE UNIQUE INDEX "InstitutionalProviderConfig_institutionId_providerKey_key" ON "InstitutionalProviderConfig"("institutionId", "providerKey");
CREATE INDEX "InstitutionalProviderConfig_enabled_authorized_idx" ON "InstitutionalProviderConfig"("enabled", "authorized");
