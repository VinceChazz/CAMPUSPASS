# CampusPass

Single-organizer college event booking, payments and QR entry platform. This TypeScript monorepo contains a NestJS API, Next.js web app, Expo mobile app, shared contracts and Prisma/PostgreSQL schema.

## Foundation status (Phase 1.1)

- PostgreSQL model for identity and roles, events, bookings, tickets, payment/refund records, scans, notifications and audit logs.
- Email/password registration and login with bcrypt hashing (cost 12), JWT bearer tokens (12-hour expiry), input validation and duplicate-email handling.
- Role guards with `ADMIN`, `STUDENT` and `STAFF`; new accounts can only self-register as `STUDENT`. `/access/student`, `/access/staff` and `/access/admin` illustrate role-gated API routes.
- Next.js upgraded to the latest tested 15.x release; web production build succeeds.
- Expo Android JavaScript bundle succeeds. Native mobile features have not yet been implemented.
- Automated API unit tests for registration, password hashes, login, invalid/duplicate credentials, token expiry and role access. PostgreSQL integration test is opt-in.

This is a stabilized foundation, **not a production-ready event booking product**. Admin/user provisioning, event CRUD, booking and inventory logic, Razorpay, tickets, scanner, refunds and end-to-end tests remain outstanding. No privileged registration route exists; admin/staff roles need controlled provisioning before use.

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
npm run db:migrate -- --name foundation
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
npm run db:migrate -- --name foundation
```

Start each service in its own terminal from repository root with `npm run dev:api`, `npm run dev:web`, or `npm run dev:mobile`.

## Database, tests and builds

PostgreSQL Compose maps port 5432 and uses the development-only user/password in `docker-compose.yml`; do not reuse these defaults in production. `DATABASE_URL` defaults to `postgresql://campuspass:campuspass@localhost:5432/campuspass?schema=public`.

```bash
npm run db:generate
npm run db:migrate -- --name foundation
npm run test -w @campuspass/api
npm run build
```

Database connectivity integration test (requires working PostgreSQL and a generated client): set `RUN_DB_INTEGRATION=1` and `DATABASE_URL`, then run `npm run test -w @campuspass/api`. The health endpoint is `GET http://localhost:4000/health`. Register with `POST /auth/register` and JSON `{ "email": "student@example.edu", "name": "Student", "password": "at-least-8-chars" }`; login at `POST /auth/login`. Use returned `accessToken` as `Authorization: Bearer <token>` for `/access/student`, `/access/staff`, or `/access/admin`.

## Troubleshooting

- **Docker not found / daemon unavailable:** install and start Docker Desktop (Windows/macOS) or Docker Engine (Linux), then retry `docker compose up -d postgres`. Or provision PostgreSQL separately and update `DATABASE_URL`.
- **Port 5432 is busy:** change the host side of the Compose port mapping, e.g. `"5433:5432"`, and update the host port in `DATABASE_URL`.
- **Prisma engine download/network failure:** `prisma generate` and migration need Prisma native engines from `binaries.prisma.sh`. Check proxy/firewall access, rerun `npm ci` and `npm run db:generate`; this environment could not reach the engine host, so schema validation/migration could not be completed here.
- **API exits on startup:** check PostgreSQL is healthy, `DATABASE_URL` is reachable, `.env` is at repo root, and `JWT_SECRET` is at least 32 characters. For production it must not be omitted.
- **Expo entry/bundling issues in the monorepo:** run the command from `apps/mobile` (`npx expo start` or `npx expo export --platform android`), rather than invoking Expo from the repository root.
- **Stale or inconsistent dependencies:** remove `node_modules` and rerun `npm ci` (do not delete `package-lock.json`).

## Security audit note

The initial lockfile reported 61 advisories. A non-forced `npm audit fix` and a tested Next.js 15.x upgrade were applied; the latest audit snapshot still reports 74 advisory records (1 critical, 17 high, 53 moderate, 3 low), many transitive and overlapping. Remaining direct findings include Nest CLI/common/core/platform, Expo, Jest, Next, Prisma, React Native and ts-jest. Most suggested fixes require framework/SDK major upgrades, so `npm audit fix --force` was intentionally not used. See `docs/security-audit.md` for details and remediation recommendations. Do not deploy publicly until these findings are triaged and addressed.

## Deployment

Production requires managed PostgreSQL, strong secret management, HTTPS, restricted CORS, backups, monitoring, object storage, email and validated payment webhooks. Razorpay is not implemented; keep any merchant account in test mode. Complete remaining booking, payment, digital-ticket, staff-scanner and mobile phases before release. See `docs/architecture.md` and `docs/launch-checklist.md`.
