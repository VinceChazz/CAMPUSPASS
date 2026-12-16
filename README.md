# CampusPass

Single-organizer college event booking, payments and QR entry platform. This repository is a TypeScript monorepo with a NestJS API, Next.js web app, Expo mobile app, shared contracts and Prisma/PostgreSQL.

## Phase 1 status

- Monorepo scaffolding for API, web, mobile and shared package.
- PostgreSQL schema for identity/roles, event inventory, bookings, individual tickets, payments/refunds, attendance scans, notifications and audit logs.
- Email/password registration and login endpoint (bcrypt cost 12, JWT session); registration assigns only the attendee role.
- API validation and CORS baseline, plus health endpoint.
- Local PostgreSQL Docker Compose configuration.

Not implemented yet: role-protected admin/staff management, event APIs, booking/payment/ticket issuance, mail/storage, production session hardening and full test suite. This is a Phase 1 foundation, not a production-ready release.

## Run locally

Prerequisites: Node.js 20+, npm 10+, Docker Desktop or Docker Engine.

1. `cp .env.example .env` and replace `JWT_SECRET` with a long random secret.
2. `docker compose up -d postgres`
3. `npm install`
4. `npm run db:generate`
5. `npm run db:migrate -- --name foundation` (first setup; creates migration and database tables)
6. Start API: `npm run dev:api` (port 4000)
7. In another terminal, start web: `npm run dev:web` (port 3000)

Health check: `GET http://localhost:4000/health`. Register: `POST /auth/register` with `{ "email", "name", "password" }`; login: `POST /auth/login` with `{ "email", "password" }`.

Start mobile development with `npm run dev:mobile`; install Expo Go on a device for development. Mobile workflows are not implemented yet.

## Deployment and next steps

1. Provision managed PostgreSQL and configure `DATABASE_URL`.
2. Configure the API environment variables in the hosting provider; deploy API and run Prisma migrations.
3. Deploy the Next.js app and set `WEB_URL`/`API_URL` to the deployed origins.
4. Add Razorpay test-mode keys and webhook endpoint before implementing/testing payments; do not switch to live until webhook/signature handling and refunds are verified.
5. Configure S3-compatible media storage and transactional email.
6. Build remaining phases and tests before public launch; submit the Expo app through EAS builds when mobile flows are complete.

See `docs/architecture.md` and `docs/launch-checklist.md`.
