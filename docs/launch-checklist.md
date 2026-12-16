# Launch checklist

## Local development
- [ ] Node.js 20+, npm 10+, Docker installed.
- [ ] Copy `.env.example` to `.env`; set a unique `JWT_SECRET`.
- [ ] `docker compose up -d postgres`
- [ ] `npm install && npm run db:generate`
- [ ] `npm run db:migrate -- --name foundation`
- [ ] Start API and web; verify `GET /health`.

## Before any public launch
- [ ] Complete event management, booking transactions, payment webhooks/refunds, ticket PDFs/email and atomic scanner endpoints.
- [ ] Add and run automated unit, integration, concurrency and end-to-end tests.
- [ ] Replace development JWT configuration with secret-managed, rotated credentials and production session strategy.
- [ ] Enable HTTPS, CORS allowlist, rate limiting per identity/IP, logging/alerting, backups and restore test.
- [ ] Provision PostgreSQL, object storage and transactional email; configure domain and DNS.
- [ ] Razorpay test merchant account: implement signature and webhook validation; replay/idempotency tests; verify refund process before live keys.
- [ ] Verify privacy notice, retention, cancellation/refund terms, access control and incident response.
- [ ] Deploy API and migrations, deploy web, smoke test end-to-end, then build/test mobile with Expo EAS and distribute via internal testing.
