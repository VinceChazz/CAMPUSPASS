# Session revocation

Status: the current interim behaviour is implemented and tested. The target design below is
**approved as the future direction but not implemented**. It needs the Phase 3 schema
migration described in `docs/phase3-schema-proposal.md`. No schema change has been made.

## Current implementation (interim)

- Each JWT carries `sub` (user id) and `sv` (session version). `sv` is `User.updatedAt` in
  milliseconds.
- `AuthGuard` reloads the user and their roles on every request. It rejects the token if
  `sv` no longer matches `updatedAt`, or if the account has no roles.
- `AccountService.setRoles` replaces the roles and bumps `updatedAt` in one transaction.
  `AccountService.revokeSessions` bumps `updatedAt` only. Bumps are strictly increasing
  (`nextSessionVersion`), so two revocations in the same millisecond still differ.
- Logout clears this browser's cookies. The token itself stays valid until it expires (12h).

## Verified behaviour

| Path | Behaviour | Evidence |
|---|---|---|
| Profile update (`PATCH /students/me`) | Writes `UserProfile` only. Does not touch `User.updatedAt`, so sessions survive. | Integration test: "profile edits do not revoke sessions". |
| Role change | `setRoles` replaces roles and bumps `updatedAt`. Old tokens are rejected on the next request. | Integration test: demoted admin locked out, new role enforced. |
| Deactivation (no roles) | `setRoles(id, [])` blocks login and rejects existing tokens. | Integration test: deactivation blocks login and invalidates tokens. |
| Logout (this browser) | Clears `cp_session` and `cp_csrf`. The token stays valid until it expires. | Integration test: cookies cleared. Limitation documented in the README. |
| Logout everywhere (`POST /auth/logout-all`) | Calls `revokeSessions`. Cookie and bearer sessions both stop on the next request. | Integration test. |
| Any role-management path | `UserRole` is written only in `AccountService.setRoles`. No seed script or other code writes roles. | Source search of `apps/api`, `packages`, and scripts. |

**Gap: no production caller of `setRoles` exists.** No admin endpoint can change a role or
deactivate an account yet. The path is correct but reachable only from code and tests. Any
future endpoint must go through `AccountService`.

**Password change: not applicable yet.** No password change or reset endpoint exists. When
one is added, it must revoke sessions (see the target design).

## Why `User.updatedAt` is not the long-term session version

- It conflates "the row changed" with "sessions were revoked". Prisma's `@updatedAt` sets
  the column on every `user.update`. A future email or password change would silently log
  out every device, and a future developer could cause the same by accident.
- It cannot identify a single session, so it cannot support individual revocation.

It is acceptable only as the Step 0 interim measure.

## Target design (approved direction, not implemented)

1. **Dedicated `Session` model.** One row per login: `id`, `userId`, `createdAt`,
   `expiresAt`, `revokedAt` (nullable), `lastSeenAt` (optional, updated at a coarse
   interval), and optional device metadata. Store only the session id, never the token.
2. **Account-wide version.** `User.sessionVersion` (integer, default 0), separate from
   `updatedAt`. Account-wide revocation increments it. Individual revocation sets
   `Session.revokedAt`.
3. **Token claims.** `sub` (user id), `sid` (session id), and `sv` (the user's
   `sessionVersion` at issue time). The token is rejected if `sv` differs from the current
   version, if the session row is missing, revoked, or expired, or if the account has no roles.
   Roles are still reloaded per request.
4. **Revocation rules:**
   - **Individual logout:** set `revokedAt` on the current session. Clear the browser
     cookies. Mobile calls the same endpoint with its bearer token.
   - **Revoke one device:** set `revokedAt` on the chosen session (a device list is then possible).
   - **Logout everywhere (`logout-all`):** increment `sessionVersion` and set `revokedAt` on
     all of the user's active sessions.
   - **Password change or reset:** increment `sessionVersion` and revoke all sessions. The
     session that performed the change may be re-issued, and that decision should be
     recorded in the change.
   - **Role change:** increment `sessionVersion`, in the same transaction as the role write.
   - **Deactivation (empty roles):** increment `sessionVersion`, in the same transaction.
   - **Profile update:** must not change `sessionVersion` or any `Session` row. A test
     asserts this, as the current test does for `updatedAt`.
5. **Per-request cost.** One read of `User` (already happens) plus one primary-key read of
   `Session`. The check is cheap and indexed.
6. **Expiry and cleanup.** Session expiry stays at 12 hours (or a configured value).
   A scheduled job deletes sessions that expired more than a retention period ago.
7. **Privacy.** Device metadata (user agent, IP address) is personal data. Store it only if
   the device list needs it, keep it short-lived, and document it.

## Migration and rollout (requires approval)

- Migration is additive only: `CREATE TABLE "Session"` with indexes on `userId` and
  `expiresAt`, and `ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0`.
  No backfill is needed and nothing is dropped.
- Deploy order: (1) apply the additive migration, (2) deploy code that issues `sid` and
  checks `Session` rows, (3) reject tokens that lack `sid`, which forces one re-login.
  Before step 3, tokens without `sid` are accepted only until expiry.
- Rollback: the new code can be reverted while the additive columns and table remain
  harmless.

## Required tests before rollout

- Revoking one session leaves the user's other sessions working.
- Logout-all rejects every existing token, for both cookie and bearer sessions.
- Role change and deactivation reject existing tokens on the next request.
- Password change revokes all sessions except the one it re-issues, if that decision is taken.
- Profile updates leave every session working.
- An expired or missing `Session` row is rejected even when the signature is valid.
- A token without `sid` is rejected after the cutover.
- Concurrent revocation and login cannot leave a session valid after logout-all.

## Limitations until the migration is approved

- A stolen token stays valid until it expires (12 hours) unless logout-all is called.
- Logout is per browser.
- No admin endpoint exists for role changes or deactivation.
