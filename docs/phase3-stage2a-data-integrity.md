# Phase 3 Stage 2A data-integrity and lifecycle notes

## Membership lifecycle compatibility

New administrative decisions use `SUSPENDED` and `DEACTIVATED` as distinct, terminal historical states. The existing `REVOKED` enum value is retained as a legacy-only state for records written before this distinction existed. The migration does not guess whether a historical `REVOKED` row meant suspension or deactivation, does not rewrite its status, and does not delete membership or audit data. New API decision paths never write `REVOKED`; they only transition current `PENDING` or `VERIFIED` memberships to `SUSPENDED` or `DEACTIVATED`. There is no reactivation transition. A future application must create a new membership record.

`EXPIRED` remains a separate historical state and is not eligible. Eligibility requires a current `VERIFIED` record, an active institution, and either no expiration or an expiration later than the current time. All terminal states are ineligible.

## Database integrity

A composite foreign key from `InstitutionMembership(departmentId, institutionId)` to `Department(id, institutionId)` prevents a membership from associating a department owned by another institution. A null `departmentId` remains valid for institution-wide memberships. Department identifiers are canonical uppercase, trimmed values enforced by a database check constraint; the existing `(institutionId, code)` unique key therefore rejects identifiers that differ only in case. The department-id index is represented in Prisma with `@@index([departmentId])`.

## Audit guarantees

Membership state changes and their corresponding existing `AuditLog` inserts are issued in the same Prisma transaction. Audit rows retain the acting administrator, action, database creation timestamp, and reason in metadata where applicable. This is an application-level transactional guarantee. It is not database-level tamper protection: privileged database users or future write paths that bypass these service methods can change membership records without the associated application audit behavior. No parallel audit system is introduced.

## Migration ordering and safety

The first new migration only adds `SUSPENDED` and `DEACTIVATED` enum labels. A following migration replaces the department foreign key with the composite key, adds the referenced composite unique index and canonical-code check, and updates the existing membership state check to allow the distinct terminal states while retaining legacy `REVOKED` rows. The Stage 1 migrations are unchanged. These migrations are additive/constraint changes; do not apply them to a development database without explicit approval. The code-canonicality migration intentionally aborts if it encounters a pre-existing non-uppercase or whitespace-padded department code instead of silently changing data.
