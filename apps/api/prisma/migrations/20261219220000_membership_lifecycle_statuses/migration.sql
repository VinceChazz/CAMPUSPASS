-- Add distinct states for new administrative decisions. Keep REVOKED as a
-- legacy-only status: historical rows do not always have enough audit context
-- to safely infer whether they represented suspension or deactivation.
-- This is its own migration so PostgreSQL commits the enum additions before
-- a later migration uses the new values in a CHECK constraint.
ALTER TYPE "MembershipStatus" ADD VALUE 'SUSPENDED';
ALTER TYPE "MembershipStatus" ADD VALUE 'DEACTIVATED';
