-- CreateEnum
CREATE TYPE "EventAccess" AS ENUM ('INSTITUTION_ONLY', 'EXTERNAL_ALLOWED', 'OPEN_TO_ALL');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'ORGANIZER';

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "access" "EventAccess" NOT NULL DEFAULT 'INSTITUTION_ONLY',
ADD COLUMN     "organizerId" UUID;

-- CreateIndex
CREATE INDEX "Event_organizerId_idx" ON "Event"("organizerId");

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
