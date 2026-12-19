# Phase 3 schema proposal (consolidated)

Status: **proposal only.** No migration has been written or applied, and `schema.prisma`
has not changed for this proposal. The tables marked "exists" are already in the schema
from earlier phases. Their Phase 3 behaviour (booking, payment, tickets, check-in) is
**not implemented** yet. This document covers the schema only.

## Phase 3A — VFSTR institution and membership (initial implementation scope)

CampusPass's first institution is:

- **Official name:** Vignan's Foundation for Science, Technology & Research
- **Short name/code:** VFSTR
- **Institution type:** Deemed-to-be University
- **Location:** Vadlamudi, Guntur, Andhra Pradesh, India

VFSTR is an initial Institution seed, not a privileged role. Student/Admin/Staff/Organizer
roles remain access-control concepts; institution membership is separate eligibility data.
The design must support additional institutions without changing application architecture.

### Institution models

```text
Institution
  id             uuid primary key
  code           text unique, immutable after creation
  name           text
  shortName      text
  institutionType text
  location       text
  active         boolean, default true
  createdAt      timestamp
  updatedAt      timestamp

InstitutionMembership
  id             uuid primary key
  userId         uuid foreign key -> User.id
  institutionId  uuid foreign key -> Institution.id
  status         enum PENDING | VERIFIED | REJECTED | REVOKED | EXPIRED
  evidenceType   enum nullable: INSTITUTION_ID | STUDENT_ID |
                 OFFICIAL_EMAIL | ENROLMENT_LETTER | OTHER
  evidenceReference text nullable
  verifiedAt     timestamp nullable
  expiresAt      timestamp nullable
  revokedAt      timestamp nullable
  rejectedAt     timestamp nullable
  evidenceNote   text nullable
  verifiedById   uuid nullable foreign key -> User.id
  rejectedById   uuid nullable foreign key -> User.id
  revokedById    uuid nullable foreign key -> User.id
  isCurrent      boolean, default true
  createdAt      timestamp
  updatedAt      timestamp

Event (institution relationship)
  institutionId  uuid nullable foreign key -> Institution.id
```

Database constraints:

- `Institution.code` is unique and immutable after creation.
- `InstitutionMembership` retains every verification/rejection/revocation history row.
- At most one PENDING or VERIFIED membership per user and institution is enforced with
  a partial unique index on `(userId, institutionId)` where `isCurrent = true`
  AND `status IN ('PENDING', 'VERIFIED')`.
- A renewed membership requires creating a new row and setting the prior row
  `isCurrent = false`; it must not overwrite prior evidence or verification history.
- `evidenceReference` stores only a redacted or opaque reference to evidence (for
  example a document reference or ticket number), never raw identity documents or
  unnecessary sensitive personal data.
- Evidence metadata and audit history are retained. Temporary uploaded evidence,
  if a future upload feature is introduced, is not retained indefinitely.
- Evidence retention must be configurable and should be separate from the permanent
  verification metadata and audit history.

Recommended lifecycle:

- Membership status is independent of account roles.
- `VERIFIED` alone is not sufficient; eligibility also requires `revokedAt IS NULL`
  and `expiresAt IS NULL OR expiresAt > now()`.
- `PENDING` is the default for a future membership request workflow.
- `REJECTED`, `REVOKED` and `EXPIRED` are terminal for that membership row.
  Renewal creates a new current record.
- `VERIFIED` eligibility also requires `isCurrent = true`, `revokedAt IS NULL`,
  `rejectedAt IS NULL`, and `expiresAt IS NULL OR expiresAt > now()`.
- `verifiedById` must be the ADMIN actor who approved verification.
- `rejectedById` or `revokedById` records the ADMIN actor responsible for that action.
- Existing STUDENT accounts receive no membership rows in the migration.

Restricted events use nullable `Event.institutionId` and belong to exactly one
institution through that foreign key. `NULL` is used for unrestricted or not-yet-mapped
events; this initial VFSTR migration maps only `campuspass-test-event`.

### Existing VFSTR event mapping

The existing event must be uniquely identified before data changes:

- Event ID: `178272f2-6ea7-402d-b2cb-2f42d6b7f912`
- Slug: `campuspass-test-event`
- Title: `CampusPass Test Event`
- Status: `PUBLISHED`
- Access: `INSTITUTION_ONLY`
- Capacity: `500`
- Organizer: `NULL`

The migration must not modify event or ticket records except for setting the event
`institutionId`. It must preserve event ID, title, slug, status, access, capacity, ticket
types, ticket sold-count fields and organizer ownership. This is a data-preservation
requirement, not an explicit ticket snapshot validation: the migration does not compare
ticket records against a pre-migration snapshot.

## 1. Current schema (exists)

| Area | Models |
|---|---|
| Accounts | `User`, `UserProfile`, `UserRole` |
| Events | `EventCategory`, `Venue`, `Event`, `EventSchedule`, `TicketType` |
| Phase 3 placeholders | `Booking`, `BookingAttendee`, `Ticket`, `Payment`, `Refund`, `StaffAccount`, `ScanRecord`, `Notification`, `AuditLog` |

## 2. Session model and account version (proposed)

Full design and rationale: `docs/session-revocation.md`.

```text
Session
  id          uuid     primary key
  userId      uuid     foreign key -> User.id, on delete cascade, indexed
  createdAt   timestamp
  expiresAt   timestamp, indexed
  revokedAt   timestamp, nullable
  lastSeenAt  timestamp, nullable (coarse update only)
  userAgent   text, nullable       (personal data; retained briefly, optional)
  ipAddress   text, nullable       (personal data; retained briefly, optional)

User (addition)
  sessionVersion  integer, not null, default 0
```

- Account-wide revocation (password change, role change, deactivation, logout-all)
  increments `User.sessionVersion`. Individual revocation sets `Session.revokedAt`.
- Profile updates write only `UserProfile` and never change either field.
- `User.updatedAt` stops being used for session validity once the migration is applied.

## 3. Phase 3 tables that depend on accounts

These tables already exist. They are listed here so the session design covers every place
account state affects access.

| Table | Account dependency | Session effect |
|---|---|---|
| `StaffAccount` (1:1 with `User`) | Staff scanning privileges | Deactivating the user (role change) revokes sessions. The staff record should also be deactivated in the same transaction. |
| `ScanRecord` | Recorded against the staff member who scanned | No session effect. Retained for audit. |
| `Booking` / `Payment` / `Refund` | Owned by the student | Account deactivation must not delete these. Revoking sessions only blocks access. |
| `AuditLog` | Actor reference | Record session revocations here (for example `session.revoked`, `session.revoked_all`, `role.changed`). |
| `Notification` | Cascades on user delete | No session effect. |

## 4. Migration order (when approved)

1. Institution migration: add Institution, InstitutionMembership, and Event.institutionId
   structures, seed VFSTR, and map the uniquely verified test event.
2. Application code: add institution/member administration, exact eligibility checks,
   and public/discovery DTO fields without changing public visibility behavior.
3. Relevant acceptance tests: validate mapping, default unverified state, admin-only
   verification, expired/revoked denial, public discovery, and unchanged event/ticket data.
4. Additive session migration: `Session` table, indexes, and `User.sessionVersion` with default 0.
   No backfill, nothing dropped.
5. Application code: issue `sid`, check `Session` and `sessionVersion`, write `AuditLog` for
   revocations.
6. Reject tokens without `sid` (one forced re-login).
7. Later, once stable: scheduled cleanup of expired sessions.

Phase 3 booking, payment, ticket, and check-in tables are not changed by this proposal.
Their schema decisions (including row-locked or serialisable inventory and hashed ticket
tokens, as `docs/architecture.md` requires) are a separate proposal.

## 5. Institution migration and data-backfill plan

The first migration is an additive migration. It must not alter or delete existing event
data except for setting the approved event's `institutionId`. Existing ticket, booking,
payment and refund records must remain unchanged.

1. Create `Institution`.
2. Create `InstitutionMembership` and required indexes, foreign keys and constraints.
3. Add nullable `Event.institutionId` with a foreign key to `Institution`.
4. Create or retrieve VFSTR using `code = 'VFSTR'`.
   The Institution primary key is generated as a UUID by the database; no permanent
   VFSTR UUID is embedded in application or migration identity.
5. Insert or retrieve the official name, short name, institution type and location.
6. Read the VFSTR Institution ID by `WHERE code = 'VFSTR'` after uniqueness is enforced.
7. Use the independently verified event UUID
   `178272f2-6ea7-402d-b2cb-2f42d6b7f912` consistently in migration SQL,
   test fixtures, release records and verification snapshots.
8. Locate exactly one event by the independently verified ID only.
   The migration must not perform a fallback lookup by title or slug.
9. Fail the migration if the event lookup returns zero or multiple rows. PostgreSQL
   primary-key uniqueness normally makes multiple rows impossible, but the migration
   must still guard and abort on an unexpected or ambiguous lookup.
10. Abort if the event is already associated with a non-VFSTR institution.
   If it is already associated with VFSTR, the migration may be treated as idempotent
   but must still verify every protected invariant.
11. Verify the event against the approved snapshot:
   - ID and slug are the expected values.
   - `campuspass-test-event` still has the same ID and title.
   - it remains `PUBLISHED` and `INSTITUTION_ONLY`;
   - `organizerId` remains NULL;
   - its capacity remains `500`;
   - no ticket-type or sold-count snapshot comparison is performed by this migration;
12. Set `Event.institutionId = VFSTR ID` only after all checks pass.
13. Verify within the same transaction that the event has exactly the VFSTR association
   and raise an exception if not.
14. Raise an exception and roll back all institution/mapping changes if any invariant fails.

Expected data snapshot:

| Field | Expected value |
|---|---|
| Event ID | `178272f2-6ea7-402d-b2cb-2f42d6b7f912` |
| Slug | `campuspass-test-event` |
| Title | `CampusPass Test Event` |
| Status | `PUBLISHED` |
| Access | `INSTITUTION_ONLY` |
| Organizer ID | NULL |
| Capacity | `500` |
| Ticket types | Preserve without modification; no explicit ticket snapshot validation is performed |

The migration must never create InstitutionMembership rows, never mark existing STUDENT
accounts as VERIFIED or PENDING, and never assign an organizer. It must not modify or
backfill confirmed tickets or bookings.

### Rollback limitations

The migration is transactional and should roll back schema/data changes made within
the migration when any guarded check fails. It is not a guarantee that a later
application or operational rollback can reconstruct manually changed evidence or
membership history. Backups and migration/test-environment evidence remain mandatory.
Applying the migration before deployment is preferred; if deployment tooling supports
only later application rollout, the application must remain backward-compatible during
the migration window.

### Safe SQL shape

The migration should use a transaction and guarded checks rather than a silent `UPDATE`.
Conceptually:

```sql
DO $$
BEGIN
  IF (SELECT count(*) FROM "Event"
      WHERE id = '178272f2-6ea7-402d-b2cb-2f42d6b7f912') <> 1 THEN
    RAISE EXCEPTION 'VFSTR preflight: expected event is missing or ambiguous';
  END IF;
END $$;
```

PostgreSQL must verify title/status/access/organizer/capacity before setting
`institutionId`. Ticket records are not changed, but the Stage 1 migration does not
explicitly compare ticket types, capacities or sold counts against a pre-migration
snapshot. Any future explicit ticket snapshot validation must be implemented and
verified separately.

## 6. Institution membership and administrator workflow

Membership remains separate from `UserRole`. Only a platform ADMIN can create, reject,
verify or revoke memberships in this phase:

1. A request or PENDING record may be created by the user or an ADMIN, subject to
   administrator input about the eventual workflow.
2. ADMIN verifies the member with a dedicated admin endpoint or UI workflow.
3. Verification writes `status = VERIFIED`, `isCurrent = true`, `verifiedAt`,
   ADMIN-selected nullable `expiresAt`, `verifiedById`, `evidenceType`, and an optional
   redacted evidence reference or evidence note.
   Evidence type is restricted to `INSTITUTION_ID`, `STUDENT_ID`, `OFFICIAL_EMAIL`,
   `ENROLMENT_LETTER`, or `OTHER`. The evidence reference is optional and must not
   contain unnecessary identity-document numbers or document contents.
4. ADMIN rejection writes `status = REJECTED`, `rejectedAt`, `rejectedById`,
   and relevant evidence/audit fields.
5. ADMIN revocation writes `status = REVOKED`, `revokedAt`, `revokedById`,
   and sets `isCurrent = false`.
6. Membership changes do not revoke login sessions.
7. Expiration is data-driven through `expiresAt` and eligibility must be re-evaluated
   immediately on every request. EXPIRED status may be persisted by a check or job,
   but a stale `VERIFIED` record with a past expiry is never eligible.
   No automatic expiry period is configured. The ADMIN explicitly supplies expiresAt
   when verifying membership; `expiresAt = NULL` means no expiry.
8. Renewal after rejection, expiration or revocation creates a new InstitutionMembership
   record; it does not overwrite evidence or verification history. The prior current row
   is set `isCurrent = false`, and the database partial unique index ensures only one
   PENDING or VERIFIED row remains as the current row.
9. Public registration remains STUDENT-only and must not accept institution or membership
   fields.
10. Institution-only registration eligibility requires a current, matching VERIFIED
    membership whose revocation/rejection fields are empty and whose expiry is optional
    or in the future.
11. Revocation or expiry immediately makes all affected unconfirmed reservations
    ineligible. Release their reserved capacity and audit the membership status,
    reservation ID and reason.
12. Eligible attendees in group bookings may continue. The affected attendees' parts
    must be re-evaluated independently without depriving eligible attendees of valid
    reservation capacity.
13. If checkout is already active, invalidate the affected checkout attempt and require
    controlled cancellation or re-quotation before a new attempt may proceed.
14. Confirmed tickets remain valid and must not be silently cancelled or invalidated
    by a later membership change. A later ticket cancellation requires an explicit,
    separately audited administrative process.
15. `EXTERNAL_ALLOWED` remains per-event policy. `OPEN` or `APPROVAL_REQUIRED` is chosen
    only for the event; no platform-wide external default is established.

Audit requirements:

- Record verification and revocation actions in AuditLog.
- Include institution ID, membership ID, actor ID, previous status and new status.
- Never place raw membership documents or personal credentials in AuditLog metadata.

Public discovery must continue to expose published events regardless of the user's
eligibility; registration eligibility is enforced only at booking/registration time.

## 6A. External and registration API behavior

- Institution membership failures use a consistent application response code:
  `REGISTRATION_NOT_ELIGIBLE`.
- The response should not disclose whether another user's institution information,
  membership evidence or verification details exist.
- Public event list/detail APIs must not expose membership details or verification state.
  Event access remains a public policy value; eligibility is decided server-side.
- `INSTITUTION_ONLY` events require the institution's active verified membership.
- `EXTERNAL_ALLOWED` events require the event-specific policy:
  `OPEN` or `APPROVAL_REQUIRED`.
- `OPEN_TO_ALL` and external policies must not be confused with institution eligibility.
- The institution model and VFSTR mapping do not depend on a future event's external policy.

## 7. Relevant acceptance tests

The implementation should add tests for at least:

| Area | Acceptance |
|---|---|
| VFSTR seed | Exactly one Institution has code VFSTR with the specified name/type/location |
| Institution ID | VFSTR ID is generated and retrieved by unique code; no permanent hardcoded UUID is used |
| Event UUID verification | The exact current-database UUID is independently verified and fixed in the migration |
| Event mapping | The exact event ID maps once to VFSTR; no fallback lookup or extra event mapping occurs |
| Existing event | ID, slug, title, PUBLISHED status, INSTITUTION_ONLY access, organizer NULL and capacity 500 remain unchanged |
| Existing tickets | Ticket records are not modified; explicit pre/post ticket snapshot validation is a separate future check |
| Existing bookings | Booking, attendee and payment/refund history remains unchanged |
| Membership separation | Creating or updating roles never creates membership rows |
| Public registration | Every registration method creates STUDENT only and ignores institution payload fields |
| Admin verification | Only ADMIN can set membership VERIFIED; no public/self-service verification endpoint |
| No automatic verification | Zero existing STUDENT accounts receive verified VFSTR membership |
| Evidence history | VERIFIED/REJECTED/REVOKED rows record allowed evidence type, optional reference, actor and timestamp without document contents or unnecessary identity numbers |
| Evidence retention | Verification/audit metadata remains; temporary uploaded evidence follows a configurable retention policy and is not permanent |
| Current membership | Partial unique index permits at most one `(userId, institutionId)` row where `isCurrent = true` AND status is `PENDING` or `VERIFIED` |
| Renewal history | Renewal creates a new record, marks the prior row non-current and preserves prior evidence |
| VERIFIED eligibility | Current VERIFIED, revokedAt/rejectedAt NULL and valid unexpired time passes |
| Revoked eligibility | Current VERIFIED status with revokedAt set fails immediately |
| Rejected eligibility | REJECTED status fails and is not converted by modifying the historical row |
| Membership expiry | expiresAt is nullable; verification creates no automatic expiry period; past expiresAt fails immediately |
| PENDING eligibility | PENDING status fails |
| Public discovery | Institution-only PUBLISHED event remains publicly discoverable |
| Registration eligibility | Institution-only event returns `REGISTRATION_NOT_ELIGIBLE` for unverified or mismatched users |
| Public API privacy | Public event APIs do not expose membership, evidence or verification state |
| External policy | `EXTERNAL_ALLOWED` event policy is separately OPEN or APPROVAL_REQUIRED; no platform default is inferred |
| Active reservations | Revocation or expiry immediately releases affected unconfirmed reservations, with capacity released and reason audited |
| Group bookings | Eligible attendees in group bookings continue while affected attendees are independently re-evaluated |
| Active checkout | Membership invalidation invalidates the affected checkout attempt and requires controlled cancellation/requote |
| Confirmed tickets | Membership revocation or expiry never silently invalidates confirmed tickets; only audited administrative cancellation can do so |
| Spoof resistance | Request payload cannot set institutionId, membership status or verifiedById |
| Migration rollback | Mismatch, conflict or ambiguous lookup fails and rolls back institution/mapping changes |

## 8. Implementation sequence

1. Fetch/sync baseline and confirm migration approvals; do not implement while local and remote diverge.
2. Add Institution, InstitutionMembership, membership evidence/history fields,
   `Event.institutionId`, indexes and constraints to Prisma.
3. Generate a reviewed migration and explicit VFSTR backfill.
4. Run migration against a disposable test database and verify rollback/uniqueness.
5. Add read-only institution/membership data access and ADMIN verify/reject/revoke workflows.
6. Add institution-only eligibility checks at registration/booking entry points,
   including active reservation re-evaluation and confirmed-ticket preservation.
7. Keep public discovery unchanged and do not expose membership metadata.
8. Add unit and integration acceptance tests.
9. Run migration status, drift, backend build and relevant test suites.
10. Deploy migration before application eligibility checks unless deployment tooling requires a coordinated release.

## 9. Migration approval checklist

Before applying the migration:

- [ ] Live database backup/snapshot completed.
- [ ] Migration uses a transaction and has no destructive `DROP`, rewrite or record merge.
- [ ] VFSTR code (`VFSTR`) and generated-UUID identity approach are approved.
- [ ] Institution migration retrieves VFSTR by unique code.
- [ ] The exact existing event UUID has been independently verified against the current database.
- [ ] The verified UUID is used consistently in migration SQL, tests and release records.
- [ ] No migration or implementation proceeds while the event UUID is uncertain.
- [ ] Exact event ID/slug/title/status/access/organizer/capacity snapshot is approved.
- [ ] Ticket preservation has been reviewed separately; this migration does not perform an explicit ticket snapshot comparison.
- [ ] Migration fails if event identity is missing, ambiguous or already tied to a conflicting institution.
- [ ] Migration verifies all guarded invariants before commit.
- [ ] Existing memberships/institution rows are absent or migration is idempotency-tested.
- [ ] No existing STUDENT account receives membership.
- [ ] No existing booking/ticket/payment/refund record is changed.
- [ ] PostgreSQL role can create types/tables/constraints/indexes and insert seed data.
- [ ] Integration environment proves migration rollback and repeat-safety.
- [ ] Application remains compatible while the migration is in progress.

## Decisions needed before approval

- **Evidence upload retention:** Administrator must approve the configurable retention
  duration and deletion procedure for temporary evidence uploads, if such a feature is
  implemented later. Verification metadata and audit history remain permanent according
  to the project's retention policy.
- **Future EXTERNAL_ALLOWED events:** Each future event owner/administrator must choose
  OPEN or APPROVAL_REQUIRED; no platform-wide policy is required for VFSTR mapping.
- **Exact event UUID:** The verified UUID is
  `178272f2-6ea7-402d-b2cb-2f42d6b7f912`; no alternative UUID may replace it without
  a separate administrator-approved data review.
- Whether a password change keeps the session that performed it (recommended: re-issue it).
- Retention period for expired sessions, and whether IP address and user agent are stored at all.
- Whether `StaffAccount` deactivation is automatic when a user loses the STAFF role.
