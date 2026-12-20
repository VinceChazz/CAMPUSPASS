# CampusPass

Single-organizer college event booking, payments and QR entry platform. This TypeScript monorepo contains a NestJS API, Next.js web app, Expo mobile app, shared contracts and Prisma/PostgreSQL schema.

## Status

### Phase 2 — event management & discovery (current)

- **Public event API**: `GET /events` (search, category, date-range and upcoming filters, sorting, pagination), `GET /events/featured`, `GET /events/categories`, `GET /events/:id` (by UUID or slug). Only `PUBLISHED` events are ever returned; drafts and cancelled events return 404.
- **Admin event API** (ADMIN only): full CRUD plus `publish`, `unpublish`, `cancel`, guarded delete (drafts without bookings only) and poster upload/removal. Overview statistics (`GET /admin/events/stats`) are computed live from PostgreSQL — no fabricated booking/revenue numbers.
- **Student API**: `GET/PATCH /students/me` (profile plus booking/ticket history, which stays empty until Phase 3).
- **Poster uploads** behind a `StorageService` abstraction with a local-disk implementation: MIME + magic-byte validation, 5 MB cap, generated UUID filenames, files served from `/uploads/*`; only the URL is stored in PostgreSQL.
- **Web app**: student homepage (hero search, featured/upcoming sections, category chips), event discovery page with filters and pagination, event detail pages with ticket types and a Phase-3 booking placeholder, login/register, protected student dashboard, and a full admin console (overview stats, event table with search/filter/pagination, create/edit forms with multi-ticket editor, publish/unpublish/cancel/delete dialogs). All data comes from the live API through Next.js rewrites (`/api/*` and `/uploads/*` are proxied to the backend).
- **Prisma**: `engineType = "client"` (Rust-free query compiler) with the `pg` driver adapter — no native engine binaries required at runtime. Two migrations exist: `20261216145605_foundation` and `20261216161000_phase2_event_management` (adds `Event.maxCapacity`, `Event.featured`, `Event.registrationOpensAt`, ticket sales windows, indexes and CHECK constraints for non-negative capacity/quantity/price).
- **Tests**: 78 passing (unit + opt-in PostgreSQL integration) covering public listing, detail lookup, draft/cancelled visibility, ADMIN creation, STUDENT/STAFF rejection, publish/unpublish/cancel, delete guards, DTO capacity/price/ticket validation and poster upload validation.

### Phase 1.1 — foundation

- PostgreSQL model for identity and roles, events, bookings, tickets, payment/refund records, scans, notifications and audit logs.
- Email/password registration and login with bcrypt hashing (cost 12), JWT bearer tokens (12-hour expiry), input validation and duplicate-email handling.
- Role guards with `ADMIN`, `STUDENT` and `STAFF`; new accounts can only self-register as `STUDENT`. `/access/student`, `/access/staff` and `/access/admin` illustrate role-gated API routes.
- Next.js upgraded to the latest tested 15.x release; web production build succeeds.
- Expo Android JavaScript bundle succeeds. Native mobile features have not yet been implemented.

**Still deferred to Phase 3**: Razorpay payments, ticket purchasing, QR generation/scanning, refunds, email delivery and booking inventory reservation. No privileged registration route exists; admin/staff roles need controlled provisioning (the dev seed script creates an admin).

## Authentication and session security (Phase 3 Step 0)

- **Web** (Next.js): the session is an httpOnly, `Secure`, `SameSite=Strict` cookie named `cp_session`. JavaScript never receives the token. Writes send the double-submit CSRF token from the readable `cp_csrf` cookie in the `X-CSRF-Token` header. Browser requests with a foreign `Origin` are refused.
- **Mobile** (Expo): `POST /auth/mobile/login` and `/auth/mobile/register` return a bearer token. Store it only with `expo-secure-store` (`apps/mobile/src/auth/tokenStore.ts`).
- **Revocation**: every token carries the account's session version (`updatedAt`). Role changes (`AccountService.setRoles`), deactivation (an empty role list) and `POST /auth/logout-all` invalidate existing sessions on their next request. Roles are reloaded from PostgreSQL on every request.
- **Limits**: login is limited to 10 attempts per 15 minutes per IP and each account is locked for 15 minutes after 10 failed sign-ins (the per-account lock does not depend on IP, so it still holds when source addresses are rotated); registration is limited to 5 per hour per IP, and all other routes to `RATE_LIMIT_PER_MINUTE` per IP. Limits are in process memory (see the limitations section). Client IPs are resolved at the trusted boundary; see **Client IP and proxy trust** below.
### Client IP and proxy trust

Per-IP limits need the real client address, but the web proxy would otherwise make every browser look like one IP. The trust model is:

1. **Web server** (`apps/web/server.mjs`, started by `npm run start`/`dev`). It runs before Next's rewrites, so the `/api` proxy sees it. It removes every client-supplied forwarding header (`X-Forwarded-For`, `Forwarded`, `X-Real-IP`, and others) and writes one server-resolved `X-Forwarded-For`. It reads a chain only when the socket is listed in `WEB_TRUSTED_PROXIES`, and then takes the rightmost entry that is not a trusted proxy. The leftmost entry is never used.
2. **API** (`TRUSTED_PROXIES`). It reads `X-Forwarded-For` only when the socket peer is listed. Other peers are keyed by their socket address, so a client cannot pick its own rate-limit identity by sending a header.

Deployment requirements:

- Set `TRUSTED_PROXIES` to the web server's address (`127.0.0.1,::1` when both run on one host; the API then sees the web server as the socket peer). An empty value means every browser shares the web server's IP, and the API logs a warning at boot.
- If an edge load balancer or reverse proxy sits in front of the web server, set `WEB_TRUSTED_PROXIES` to that edge's address. The edge must **overwrite** or **append to** `X-Forwarded-For` with the address it received. Do not pass a client's header through unchanged.
- Keep the API port off the public internet and reachable only from the web server. A client that reaches the API directly is keyed by its own socket address, which is safe, but the browser-to-API path is designed to go through the web server.
- `TRUST_PROXY` has been removed. The API refuses to start while it is set, so an old boolean cannot silently widen trust.
- Per-account login lockout does not depend on IP and continues to apply everywhere.
- Limits are per process. Running several web or API instances needs a shared store (for example Redis), which is not implemented.

- **JWT_SECRET is mandatory**. There is no fallback. Placeholder and short values are rejected at start-up.
- **Logout** clears this browser's cookies. A token copied elsewhere remains valid until it expires (12 hours) unless `POST /auth/logout-all` is called. Per-session revocation needs a session table or session version column; the review and proposal are in `docs/session-revocation.md`. Profile edits do not revoke sessions.

**Local development after this change:** set `JWT_SECRET` in `.env` before starting the API. Browsers accept `Secure` cookies on `http://localhost`. For plain-HTTP testing from another device on the LAN, set `COOKIE_SECURE=false`.

## Required software

- Node.js 20.9+ (Node 22 LTS recommended), npm 10+.
- Docker Desktop (Windows/macOS) or Docker Engine (Linux) for local PostgreSQL; alternatively a PostgreSQL 15+ instance.
- Android/iOS simulator or Expo Go for device previews (optional for API/web development).

## Environment setup

Copy `.env.example` to `.env` at repository root. Required for the API: `DATABASE_URL`, `JWT_SECRET` (at least 32 characters; production must set it explicitly), `WEB_URL`, `PORT`. Razorpay, storage and email variables are placeholders until those integrations are implemented. Never commit `.env` or real credentials.

## Windows installation (PowerShell)

Open PowerShell in the cloned repository root:

```powershell
Copy-Item .env.example .env
# Edit .env and set a random JWT_SECRET (32+ characters)
docker compose up -d postgres
npm ci
npm run db:generate
npm run db:migrate
```

Open separate terminals in the repository root:

```powershell
npm run dev:api
npm run dev:web
npm run dev:mobile
```

API listens on `http://localhost:4000`; web listens on `http://localhost:3000`; Expo opens its dev launcher/QR. To use a physical phone, ensure it can reach the development machine over the local network. Mobile app screens and API integration are not complete yet.

## macOS/Linux

```bash
cp .env.example .env
# Edit .env; set a random JWT_SECRET of at least 32 characters
docker compose up -d postgres
npm ci
npm run db:generate
npm run db:migrate
```

Start each service in its own terminal from repository root with `npm run dev:api`, `npm run dev:web`, or `npm run dev:mobile`.

## Database, tests and builds

PostgreSQL Compose maps port 5432 and uses the development-only user/password in `docker-compose.yml`; do not reuse these defaults in production. `DATABASE_URL` defaults to `postgresql://campuspass:campuspass@localhost:5432/campuspass?schema=public`.

```bash
npm run db:generate
npm run db:migrate
npm run test -w @campuspass/api
npm run build
```

### Phase 2 quick start (local)

```bash
cp .env.example .env         # set DATABASE_URL, JWT_SECRET (32+ chars), WEB_URL
docker compose up -d postgres
npm ci
npm run db:generate
npm run db:migrate           # applies any pending migrations; never resets data
npm run seed -w @campuspass/api   # dev categories, demo events, admin + student accounts
npm run dev:api              # http://localhost:4000
npm run dev:web              # http://localhost:3000
```

Seed credentials (development only — override with `ADMIN_EMAIL`/`ADMIN_PASSWORD`, `STUDENT_EMAIL`/`STUDENT_PASSWORD`):

- Admin: `admin@campuspass.edu` / `AdminPass123!`
- Student: `student@campuspass.edu` / `StudentPass123!`

The web app proxies `/api/*` and `/uploads/*` to the API via `API_PROXY_URL` (default `http://127.0.0.1:4000`), so the browser never needs the backend origin. Uploaded posters live in `apps/api/uploads/` (git-ignored); seed demo posters are attached only if that directory contains the matching files.

### API surface (Phase 2)

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/events` | public | Paginated published events (`search`, `category`, `from`, `to`, `upcoming`, `sort`, `page`, `pageSize`) |
| GET | `/events/featured` | public | Featured published events |
| GET | `/events/categories` | public | Categories with published-event counts |
| GET | `/events/:idOrSlug` | public | Published event detail (404 otherwise) |
| GET | `/admin/events/stats` | ADMIN | Overview counters computed from the DB |
| GET | `/admin/events` | ADMIN | Admin listing (`search`, `category`, `status`, `sort`, paging) |
| GET | `/admin/events/:id` | ADMIN | Admin event detail (any status) |
| POST | `/admin/events` | ADMIN | Create draft event with nested ticket types |
| PATCH | `/admin/events/:id` | ADMIN | Update fields / replace ticket lineup |
| PATCH | `/admin/events/:id/publish` | ADMIN | Publish (validates schedule, tickets, capacity) |
| PATCH | `/admin/events/:id/unpublish` | ADMIN | Return to draft |
| PATCH | `/admin/events/:id/cancel` | ADMIN | Cancel permanently |
| DELETE | `/admin/events/:id` | ADMIN | Delete draft without bookings |
| POST | `/admin/events/:id/poster` | ADMIN | Upload poster (multipart `file`) |
| DELETE | `/admin/events/:id/poster` | ADMIN | Remove poster |
| GET/PATCH | `/students/me` | STUDENT | Own profile + booking/ticket history |

Database connectivity integration test (requires working PostgreSQL and a generated client): set `RUN_DB_INTEGRATION=1` and `DATABASE_URL`, then run `npm run test -w @campuspass/api`. The health endpoint is `GET http://localhost:4000/health`. Register with `POST /auth/register` and JSON `{ "email": "student@example.edu", "name": "Student", "password": "at-least-8-chars" }`; login at `POST /auth/login`. Use returned `accessToken` as `Authorization: Bearer <token>` for `/access/student`, `/access/staff`, or `/access/admin`.

## Troubleshooting

- **Docker not found / daemon unavailable:** install and start Docker Desktop (Windows/macOS) or Docker Engine (Linux), then retry `docker compose up -d postgres`. Or provision PostgreSQL separately and update `DATABASE_URL`.
- **Port 5432 is busy:** change the host side of the Compose port mapping, e.g. `"5433:5432"`, and update the host port in `DATABASE_URL`.
- **Prisma engine download/network failure:** the generated client is configured with `engineType = "client"` (Rust-free query compiler + `pg` driver adapter), so *runtime* needs no engine binaries. The Prisma CLI (`prisma generate`, `prisma migrate`) still downloads its schema engine from `binaries.prisma.sh` on first use. If that host is unreachable, generation can be forced with dummy path overrides (e.g. `PRISMA_SCHEMA_ENGINE_BINARY=/tmp/fake PRISMA_QUERY_ENGINE_LIBRARY=/tmp/fake.so npx prisma generate` in `apps/api`) and migrations can be applied by running the SQL in `apps/api/prisma/migrations/*/migration.sql` directly, inserting matching rows into `_prisma_migrations`. On a normal network `npm ci && npm run db:generate && npm run db:migrate` works unchanged.
- **API exits on startup:** check PostgreSQL is healthy, `DATABASE_URL` is reachable, `.env` is at repo root, and `JWT_SECRET` is at least 32 characters. For production it must not be omitted.
- **Expo entry/bundling issues in the monorepo:** run the command from `apps/mobile` (`npx expo start` or `npx expo export --platform android`), rather than invoking Expo from the repository root.
- **Stale or inconsistent dependencies:** remove `node_modules` and rerun `npm ci` (do not delete `package-lock.json`).

## Security audit note

The initial lockfile reported 61 advisories. A non-forced `npm audit fix` and a tested Next.js 15.x upgrade were applied; the latest audit snapshot still reports 75 advisory records (1 critical, 17 high, 54 moderate, 3 low), many transitive and overlapping. Remaining direct findings include Nest CLI/common/core/platform, Expo, Jest, Next, Prisma, React Native and ts-jest. Most suggested fixes require framework/SDK major upgrades, so `npm audit fix --force` was intentionally not used. See `docs/security-audit.md` for details and remediation recommendations. Do not deploy publicly until these findings are triaged and addressed.

## Deployment

**Verification builds without touching the production build:** set `NEXT_DIST_DIR=<directory>` before `npm run dev -w @campuspass/web` or `npm run build -w @campuspass/web`. The default is `.next`. A non-default directory makes Next rewrite `apps/web/tsconfig.json` and `apps/web/next-env.d.ts`, so revert those two files afterwards (`git checkout -- apps/web/tsconfig.json apps/web/next-env.d.ts`) and delete the directory.


Stage 2B identity and membership verification, private evidence storage, worker operation, deployment setup, retention, reviewer scope provisioning and the future authorized provider contract are documented in `docs/phase3-stage2b-identity-verification.md`. No VFSTR roster or integration is included; manual review is the working fallback.

Production requires managed PostgreSQL, strong secret management, HTTPS, restricted CORS, backups, monitoring, private shared evidence storage, SMTP and validated payment webhooks. Razorpay is not implemented; keep any merchant account in test mode. Complete remaining booking, payment, digital-ticket, staff-scanner and mobile phases before release. See `docs/architecture.md` and `docs/launch-checklist.md`.
