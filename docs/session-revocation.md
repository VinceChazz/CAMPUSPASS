# Session revocation review (Phase 3 Step 0 follow-up)

Status: review and proposal. The current behaviour is implemented and tested. The
proposal below is **not implemented** and needs approval, because it adds a migration.

## How revocation works today

- Each JWT carries `sub` (user id) and `sv` (session version). `sv` is `User.updatedAt` in
  milliseconds.
- `AuthGuard` reloads the user and their roles from PostgreSQL on every request. It rejects
  the token if `sv` no longer matches `updatedAt`, or if the account has no roles.
- `AccountService.setRoles` replaces the roles and bumps `updatedAt` in one transaction.
  `AccountService.revokeSessions` bumps `updatedAt` only. Bumps are strictly increasing
  (`nextSessionVersion`), so two revocations in the same millisecond still differ.

## Findings

| Path | Behaviour | Evidence |
|---|---|---|
| Profile update (`PATCH /students/me`) | Writes `UserProfile` only. Does **not** touch `User.updatedAt`, so sessions survive. | Integration test: "profile edits do not revoke sessions" (bearer session still valid, `updatedAt` unchanged). |
| Role change | `setRoles` replaces roles and bumps `updatedAt`. Old tokens are rejected on the next request. | Integration test: demoted admin locked out, new role enforced. |
| Deactivation (no roles) | `setRoles(id, [])` blocks login and rejects existing tokens. | Integration test: deactivation blocks login and invalidates tokens. |
| Logout (this browser) | Clears `cp_session` and `cp_csrf`. The token itself stays valid until it expires (12h). | Integration test: cookies cleared. Limitation shown in the README. |
| Logout everywhere (`POST /auth/logout-all`) | Calls `revokeSessions`. Cookie and bearer sessions both stop on the next request. | Integration test: logout-all invalidates both. |
| Any role-management path | `UserRole` is written only in `AccountService.setRoles`. No seed script or other code writes roles. | Source search of `apps/api`, `packages`, and scripts. |

**Gap: no production caller of `setRoles` or `revokeSessions` exists besides logout-all.**
No admin endpoint can change a role or deactivate an account yet. The path is correct, but
it is only reachable from code and tests. Any future endpoint that changes roles or
account state must go through `AccountService`. A direct SQL update to `UserRole` would
bypass revocation until the next `updatedAt` bump.

## Is `User.updatedAt` a suitable long-term session version?

**No, not as the long-term mechanism. It is acceptable as the Step 0 interim measure.**

- It conflates "the row changed" with "sessions were revoked". Prisma's `@updatedAt` sets
  the column on **every** `user.update`. A future email change, password change, or other
  write to the User row would silently log out every device. This fails safe, but it is
  surprising, and it is a footgun for future developers.
- It cannot express per-session revocation: there is no identity for one device or session.
- Logout cannot end a single session. Only "all sessions" is available.

## Proposal: individual-session revocation (not implemented)

Requires one additive migration. Nothing destructive, and no backfill is needed.

1. Add `User.sessionVersion Int @default(0)`. Role changes, deactivation, and logout-all
   increment it. It is decoupled from `updatedAt`.
2. Add a `Session` table: `id` (uuid, primary key), `userId` (foreign key with index),
   `createdAt`, `expiresAt` (indexed), `revokedAt` (nullable), and optional `userAgent`
   and `ipAddress` for the user's device list.
3. JWT claims become `sub`, `sid` (session id), and `sv` (the user's `sessionVersion` at
   issue time).
4. `AuthGuard` checks `sv` against `User.sessionVersion`, and checks that the session row
   exists, is not revoked, and is not expired. This is one indexed lookup per request,
   which can be cached briefly.
5. Logout sets `revokedAt` on that session only. Logout-all increments `sessionVersion`
   (or revokes every session row). A "devices" view and revoke-one action then become
   possible.
6. Rollout: deploy the migration (additive). Deploy code that issues `sid` and checks it.
   Tokens without `sid` are rejected once, which forces one re-login. A periodic job
   deletes expired session rows.

Test plan: revoke one session and confirm the other session still works. Revoke all
sessions and confirm every token is rejected. Confirm role change and deactivation still
revoke everything. Confirm that writes to other User columns do not revoke sessions.

## Limitations that remain until this is approved

- A stolen token stays valid until it expires (12 hours) unless logout-all is called.
- Revocation writes need the database. The check is per request, so a revocation takes
  effect on the next request, but a request already in flight may complete.
