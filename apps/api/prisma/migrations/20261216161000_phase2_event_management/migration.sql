-- Phase 2: event management extensions
-- Adds per-event capacity, featured flag, registration opening date and ticket sales windows.

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "maxCapacity" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "registrationOpensAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TicketType" ADD COLUMN     "description" TEXT,
ADD COLUMN     "salesStartsAt" TIMESTAMP(3),
ADD COLUMN     "salesEndsAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Event_status_featured_idx" ON "Event"("status", "featured");

-- CreateIndex
CREATE INDEX "Event_categoryId_idx" ON "Event"("categoryId");

-- CreateIndex
CREATE INDEX "Event_venueId_idx" ON "Event"("venueId");

-- CreateIndex
CREATE INDEX "EventSchedule_startsAt_idx" ON "EventSchedule"("startsAt");

-- Data-integrity checks: capacities, quantities and prices must never be negative.
ALTER TABLE "Event" ADD CONSTRAINT "Event_maxCapacity_check" CHECK ("maxCapacity" >= 0);
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_price_check" CHECK ("price" >= 0);
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_capacity_check" CHECK ("capacity" >= 0);
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_soldCount_check" CHECK ("soldCount" >= 0);
