# Phase 3 schema proposal (consolidated)

Status: **proposal only.** No migration has been written or applied, and `schema.prisma`
has not changed for this proposal. The tables marked "exists" are already in the schema
from earlier phases. Their Phase 3 behaviour (booking, payment, tickets, check-in) is
**not implemented** yet. This document covers the schema only.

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

1. Additive migration: `Session` table, indexes, and `User.sessionVersion` with default 0.
   No backfill, nothing dropped.
2. Application code: issue `sid`, check `Session` and `sessionVersion`, write `AuditLog` for
   revocations.
3. Reject tokens without `sid` (one forced re-login).
4. Later, once stable: scheduled cleanup of expired sessions.

Phase 3 booking, payment, ticket, and check-in tables are not changed by this proposal.
Their schema decisions (including row-locked or serialisable inventory and hashed ticket
tokens, as `docs/architecture.md` requires) are a separate proposal.

## 5. Decisions needed before approval

- Whether a password change keeps the session that performed it (recommended: re-issue it).
- Retention period for expired sessions, and whether IP address and user agent are stored at all.
- Whether `StaffAccount` deactivation is automatic when a user loses the STAFF role.
