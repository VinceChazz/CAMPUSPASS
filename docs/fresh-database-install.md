# Fresh CAMPUSPASS PostgreSQL install

## Why a staged install is required

The first three migrations create the base event schema and add event capacity, access, and organizer fields. The already-merged Stage 1 migration then verifies the exact event with ID `178272f2-6ea7-402d-b2cb-2f42d6b7f912` before associating it with VFSTR. It intentionally aborts if that event is missing or conflicts with its expected snapshot. A truly empty database therefore needs this deterministic fixture between migrations 3 and 4.

Do not edit the first three migrations, the Stage 1 migration, or any other applied migration to work around this prerequisite. The bootstrap is an explicit install-time step outside migration history.

## Event values required after migration 3

The initial schema requires an event ID, slug, title, description, status, category ID, venue ID, and updated timestamp. After migrations 2 and 3, the valid event also uses `maxCapacity`, `featured`, `registrationOpensAt`, `access`, and nullable `organizerId`. Stage 1 checks the ID, slug, title, `PUBLISHED` status, `INSTITUTION_ONLY` access, null organizer, and capacity 500. `Event.categoryId` and `Event.venueId` have foreign keys, so their referenced category and venue rows must exist first. The bootstrap also creates a deterministic schedule and a free `general` ticket type (capacity 50), matching the Stage 1 integration-test fixture expectations.

## Safety behavior

`apps/api/prisma/bootstrap-fresh-stage1-event.js` refuses to connect unless all of the following are true:

- `CAMPUSPASS_FRESH_DB_BOOTSTRAP=YES` is explicitly set.
- The database name starts with `campuspass_fresh_`.
- `CAMPUSPASS_FRESH_DB_NAME` exactly matches the database name encoded in `DATABASE_URL`.
- `_prisma_migrations` contains exactly the first three migrations, successfully applied and not rolled back.
- The application tables are empty, or contain only the exact fixture rows previously created by this script.

The script takes a transaction-scoped advisory lock. It inserts fixed-ID category, venue, event, schedule, and ticket rows only into an empty database. A second run verifies those exact rows and makes no writes. A conflicting event ID, slug collision, partial fixture, other application rows, or unexpected migration history causes an error. It contains no update/delete statements and never changes existing event records.

## Required command order

Run only against a newly provisioned disposable database whose name has the required `campuspass_fresh_` prefix. Set `DATABASE_URL` to that database and `CAMPUSPASS_FRESH_DB_NAME` to its exact database name. Do not point these commands at a development or production database.

From the repository root:

```bash
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a dedicated disposable database}"
: "${CAMPUSPASS_FRESH_DB_NAME:?Set the exact disposable database name}"

stage_dir="$(mktemp -d)"
trap 'rm -rf "$stage_dir"' EXIT
mkdir -p "$stage_dir/prisma/migrations"
cp apps/api/prisma/schema.prisma "$stage_dir/prisma/schema.prisma"
cp apps/api/prisma/migrations/migration_lock.toml "$stage_dir/prisma/migrations/migration_lock.toml"
for migration in \
  20261216145605_foundation \
  20261216161000_phase2_event_management \
  20261218064430_organizer_ownership_and_event_access; do
  cp -R "apps/api/prisma/migrations/$migration" "$stage_dir/prisma/migrations/$migration"
done

# 1. Apply only the first three unchanged migration directories.
DATABASE_URL="$DATABASE_URL" npx prisma migrate deploy --schema "$stage_dir/prisma/schema.prisma"

# 2. Insert/verify the expected fixture, explicitly naming the disposable DB.
DATABASE_URL="$DATABASE_URL" \
CAMPUSPASS_FRESH_DB_BOOTSTRAP=YES \
CAMPUSPASS_FRESH_DB_NAME="$CAMPUSPASS_FRESH_DB_NAME" \
npm run bootstrap:fresh-stage1-event -w @campuspass/api

# 3. Use the complete repository migration directory for Stage 1 and later.
DATABASE_URL="$DATABASE_URL" npx prisma migrate deploy --schema apps/api/prisma/schema.prisma

# 4. Run the Stage 2A database integration suite against that disposable DB.
DATABASE_URL="$DATABASE_URL" RUN_DB_INTEGRATION=1 \
npm test -w @campuspass/api -- --runInBand src/phase3-stage2a-admin.integration.spec.ts
```

The temporary staged directory copies `migration_lock.toml` unchanged and is removed on exit. The repository’s `migration_lock.toml` is not rewritten. `prisma migrate deploy` against the complete directory sees the first three migration names already applied and proceeds with the remaining migrations in order.

The integration suite creates and cleans up its own test rows. The fixed fixture event is intentionally retained for the Stage 1 mapping and regression assertions. Do not use the existing development database for this procedure or for the integration run.
