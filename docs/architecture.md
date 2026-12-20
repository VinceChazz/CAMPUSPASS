# CampusPass architecture and schema notes

## Runtime topology

Next.js web and Expo mobile clients call the NestJS JSON API over HTTPS. The API is the only component permitted to access PostgreSQL. Shared package contracts are consumed by clients and server. PostgreSQL/Prisma is the system of record. Payment provider callbacks must be signature-verified server-side; storage and email are adapters behind backend services.

## Data model

`User` has a unique normalized email, password hash and optional profile. `UserRole` gives a user one or more of STUDENT, ADMIN and STAFF. Events belong to a category and venue and have schedules and ticket types. A booking belongs to one user and event and contains attendee rows and individual tickets. Each attendee maps to one ticket; each ticket has a unique ticket number, a unique hash of its random token, and independent status. Payment/refund records belong to bookings. Scan records retain event, ticket, staff, gate, outcome and timestamp. Notifications and audit logs are separately indexed.

Inventory must be protected using serializable or row-locking transactions, not an in-memory check. Ticket consumption must be a conditional database update from CONFIRMED to USED; only the transaction that changes one row may grant entry. Persist rejected scan attempts too.

## Booking and payments

1. Authenticate and validate requested quantities/attendee data.
2. Lock/update ticket inventory transactionally; reserve a booking with an expiry.
3. For free events confirm the booking in that transaction and issue per-attendee tickets.
4. For paid events create a Razorpay order from the backend and persist a pending payment.
5. Verify checkout signature server-side; independently verify webhook signature and make processing idempotent by provider event/payment IDs.
6. Confirm booking and issue tickets only after trusted verification; release inventory on failure/expiry and use authorized backend refund flow.

## QR verification

Generate a high-entropy random token per ticket using a cryptographic RNG. Persist only a one-way hash. Put the raw token in a QR verification URL, never PII, credentials or database IDs. Staff API authenticates staff role, resolves token hash, checks event/payment/booking/ticket status, and atomically marks ticket USED. Record all scan outcomes. Offline mode is deferred: it must show unverified status and reconcile conflicts on sync.

## Configuration

See `.env.example`. Never commit real secrets. Production must use HTTPS, managed secrets, restricted database networking, backups, monitoring, secret rotation, secure rate limits and hardened auth/session policy.

## Phase 2 modules

The API is split into feature modules: `events` (public read model), `admin` (ADMIN-only event lifecycle and statistics), `students` (own-profile read/update) and `storage` (a global `StorageService` port with a local-disk adapter; an S3-compatible adapter can replace it without touching callers). Guards are exported from `auth` and applied per controller: every `/admin/*` route requires `ADMIN`, every `/students/*` route requires `STUDENT`, and public routes only ever read `PUBLISHED` events. Event dates live in `EventSchedule` (one row per event in Phase 2, multi-day schedules remain possible); ticket lineup changes are matched by name so sold inventory is never silently deleted. All admin mutations write `AuditLog` rows. The web app is a Next.js App Router client of the API: requests go to relative `/api/...` and `/uploads/...` URLs which `next.config.mjs` rewrites to the backend, keeping the browser origin-independent. Poster bytes never touch PostgreSQL — only the generated `/uploads/<uuid>.<ext>` reference is stored.

## Phase 3 Stage 2B.1 — application schema

Stage 2B.1 adds the database foundation for hybrid student identity verification: `MembershipApplication`, `ApplicationEvidence`, `VerificationAttempt` and `VerificationJob` plus their enums, kept strictly separate from the `InstitutionMembership` lifecycle. Applications are append-only history guarded by `ON DELETE RESTRICT` foreign keys and a partial unique index that allows only one open application per user and institution. A linked membership is bound to the application by a composite foreign key `(membershipId, userId, institutionId) → InstitutionMembership(id, userId, institutionId)` with one-to-one unique linkage, so an application can only ever reference a membership of the same user and institution. Evidence rows store only opaque private-storage keys — no URLs, no original filenames, no bytes — and the schema introduces no upload routes, workers or automatic approval capability. Full model definitions, integrity rules, security boundaries and migration notes: `docs/phase3-stage2b1-application-schema.md`.
