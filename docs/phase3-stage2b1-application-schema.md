# Phase 3 Stage 2B.1 — application schema foundation

Status: **merged schema foundation only.** This stage introduces the database
representation for student membership applications. It implements no API
endpoints, no upload or download routes, no storage, no OCR, no roster
import, no background workers and no automated decisions. Those arrive in
later, separately reviewed PRs.

## Models

`MembershipApplication` records one student's request for institutional
verification. It is deliberately separate from `InstitutionMembership`:

- Application status uses the new `ApplicationStatus` enum; membership status
  (`MembershipStatus`) and its Stage 2A CHECK constraint are untouched.
- There is no `DRAFT` state: an application row is created only when it is
  submitted (`SUBMITTED` default), and `submissionCount`/`lastSubmittedAt`
  track resubmissions.
- `studentId` holds the applicant's institutional student identifier. It is
  sensitive data: it must never be logged and never exposed in ordinary
  application responses (future API rules).
- `membershipId` is nullable and set only when a later approval step creates
  or links the resulting `InstitutionMembership`. The link is a composite
  foreign key
  `MembershipApplication(membershipId, userId, institutionId) → InstitutionMembership(id, userId, institutionId)`,
  so a linked membership is guaranteed to belong to the same user and
  institution as the application — a membership of another user or
  institution can never be referenced. The composite unique key
  `@@unique([membershipId, userId, institutionId])` makes the relation
  one-to-one (at most one application per membership), while PostgreSQL's
  default distinct-NULL behaviour keeps any number of unlinked applications
  (`membershipId` NULL) valid. The foreign key is `ON DELETE RESTRICT`, so
  the application-to-membership link can never disappear through a
  cascading delete.
- `decidedById`/`decidedAt` record the human administrator for human
  decisions; automated decisions are future work and must record their
  provenance explicitly (see `VerificationAttempt`).

`ApplicationEvidence` describes one submitted evidence file:

- Only metadata is stored: an opaque `storageKey` (for example `ev/<uuid>`),
  `contentType`, `sizeBytes`, `sha256`, an `EvidenceStatus` and timestamps.
- Original filenames, URLs and file bytes are forbidden in this table, and no
  static route ever serves evidence. The private storage implementation and
  the authorized, audited download endpoint belong to PR 2.
- `deletedAt` separates physical byte deletion (retention cleanup) from
  metadata retention: the row itself is permanent audit history.

`VerificationAttempt` is append-only history, one row per source invocation:

- `sourceKind` distinguishes institutional API lookups, roster imports,
  document OCR/QR analysis and human review. OCR is never authoritative
  institutional confirmation.
- `outcome` uses `VerificationOutcome`; `SOURCE_UNAVAILABLE` records outages
  separately from a confirmed `NO_MATCH`.
- `reasonCodes` is a structured text array and `extractedFields` a minimized
  JSON of match fields only — never full OCR output or ID-card contents.
- `attemptNo` sequences attempts per application and `policyVersion` records
  which decision policy interpreted the attempt. Earlier attempts are never
  overwritten.

`VerificationJob` is a database-backed job queue table for a later PR:

- Supports retries (`attempts`, `runAfter`), crash recovery (`leaseUntil`
  lease expiry) and dead-letter handling (`DEAD_LETTER`), designed for
  PostgreSQL `FOR UPDATE SKIP LOCKED` claiming. No worker runs in this PR.
- `lastError` stores a sanitized error summary only.
- `attemptKind` is a raw string so job kinds can evolve without enum churn;
  the worker PR defines the canonical value set.

## Enums

`ApplicationStatus` (`SUBMITTED`, `PROCESSING`, `NEEDS_RESUBMISSION`,
`REVIEW_REQUIRED`, `APPROVED`, `REJECTED`, `WITHDRAWN`), `EvidenceStatus`,
`VerificationSourceKind`, `VerificationOutcome` and `VerificationJobStatus`
are new PostgreSQL types. No existing enum is altered.

## Uniqueness and integrity

- `MembershipApplication_open_unique` (partial): at most one simultaneously
  open application per `(userId, institutionId)`, where open means
  `SUBMITTED`, `PROCESSING`, `NEEDS_RESUBMISSION` or `REVIEW_REQUIRED`.
  Terminal states never block a later re-application and history is never
  overwritten.
- `VerificationJob_active_unique` (partial): at most one active job per
  `(applicationId, attemptKind)` where active means `PENDING`, `PROCESSING`
  or `RETRY_WAIT`. Terminal job states allow re-enqueueing.
- The composite foreign key
  `MembershipApplication(departmentId, institutionId) → Department(id, institutionId)`
  guarantees a selected department belongs to the selected institution, with
  `departmentId` remaining nullable for institution-wide applications.
- The composite foreign key
  `MembershipApplication(membershipId, userId, institutionId) → InstitutionMembership(id, userId, institutionId)`
  binds a linked membership to the same user and institution as the
  application. Its target is the new unique key
  `InstitutionMembership_id_userId_institutionId_key`, and
  `MembershipApplication_membershipId_userId_institutionId_key` enforces the
  one-to-one application-to-membership linkage (multiple NULL links remain
  permitted because PostgreSQL treats NULLs as distinct).
- Every foreign key added by this stage uses `ON DELETE RESTRICT`, so
  application, evidence, attempt, membership and audit history cannot be
  erased by cascading deletes. The migration is purely additive: it creates
  five enums, four tables and two new unique indexes — one of which sits on
  the pre-existing `InstitutionMembership` table purely as the composite
  foreign-key target — and modifies, removes or rewrites no existing table,
  constraint, index, enum or row.

## Security and privacy boundaries

- Evidence bytes, public evidence URLs and original filenames are not stored
  anywhere in the schema; `storageKey` is opaque and server-generated.
- Sensitive fields (`studentId`, `extractedFields`, `lastError`) are subject
  to minimization rules enforced by later API/worker code: never log raw
  student IDs, image contents or OCR output.
- The schema introduces no automatic approval capability: no code path in
  this PR can create a membership or change eligibility.
- No real student data is seeded by this stage.

## Migration notes

- One new forward-only migration:
  `apps/api/prisma/migrations/20261220100000_phase3_stage2b1_application_schema`.
  Historical migrations are untouched.
- Works on a fresh database and on an existing Stage 2A database; it runs
  after `20261219221000_membership_department_integrity` in the normal
  deploy order. The staged fresh-install procedure in
  `docs/fresh-database-install.md` needs no change because it deploys the
  complete migration directory after the Stage 1 bootstrap.
- Rollback considerations: the migration is additive, so reverting it means
  dropping only the four new tables, the five new enums and the two new
  unique indexes (one of which sits on the pre-existing
  `InstitutionMembership` table as the composite foreign-key target).
  That is destructive to any application rows created after deploy and must
  never be run against a database that has accepted applications without an
  explicit data review. No rollback migration is provided, by design.

## Testing

Commands (repository root):

```bash
# Schema validation and client generation (any environment):
npm run db:generate -w @campuspass/api

# Default suite — runs the migration/schema review block without a database:
npm test -w @campuspass/api

# Optional behavioural suite — ONLY against a disposable test database,
# never a developer's main database:
DATABASE_URL="postgresql://<user>:<pw>@<host>:5432/<disposable_db>?schema=public" \
RUN_DB_INTEGRATION=1 \
npm test -w @campuspass/api -- --runInBand src/phase3-stage2b1-application.integration.spec.ts
```

The review block asserts enum values (schema ↔ migration cross-check),
additive-only SQL, both partial unique indexes with their exact predicates,
Restrict foreign keys, both composite bindings (department and membership),
the one-to-one linkage keys with NULL links permitted, migration ordering
and the evidence-privacy invariants. The gated block covers the fifteen
required behavioural cases: valid creation, department/institution mismatch
rejection, nullable department, open-application uniqueness, re-application
after a terminal state, evidence relationship integrity, attempt history
preservation, job uniqueness/status constraints, membership/user/institution
deletion restrictions, Stage 2A constraint/enum intactness, and the five
membership-linkage cases — linking to a membership of the same user and
institution, refusing another user's membership, refusing another
institution's membership, refusing a second application for one membership,
and keeping unlinked (NULL) applications valid.

## Limitations (remaining work)

- No application, evidence or institution-picker API endpoints; no student
  or administrator frontend.
- No evidence storage implementation, download endpoint, malware scanning or
  OCR (PR 2+).
- No job workers, retries, sweeps or notifications; `VerificationJob` rows
  are inert until the worker PR.
- No roster import, institution API integration, email verification or
  membership creation on approval.
- `VerificationAttempt` sequence semantics (per-application vs per-source)
  and the canonical `attemptKind` value set are fixed by the worker PR.
- Integration tests in this stage were written but could not be executed in
  the authoring environment (no disposable PostgreSQL available there); they
  must be run once against a disposable database before release.
