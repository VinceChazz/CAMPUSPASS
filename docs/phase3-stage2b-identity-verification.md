# Phase 3 Stage 2B — student identity and institutional membership verification

Stage 2B integrates the Stage 2B.1 application/evidence/job schema with private uploads, a durable verification worker, OCR assistance, institution-scoped manual review, student/admin interfaces and independent email ownership verification.

## Operational boundaries

- **Manual review is the operational fallback.** Applications without a configured, authorized provider move to `REVIEW_REQUIRED`; provider outages never cause automatic rejection.
- **No real institutional provider is shipped or activated.** The provider interface and source configuration are extensible, but no university API or roster adapter is enabled. There is no VFSTR integration and no official VFSTR roster in this project.
- The development provider is synthetic and explicitly tagged in attempts. It only returns test fixtures for `SYNTH-*` IDs, is disabled in production, and a synthetic result can never approve or reject an application.
- OCR is a convenience signal only. It stores only parsed candidate fields and Tesseract TSV word-confidence estimates associated with labeled lines in protected verification history, never the raw OCR transcript. These estimates are not calibrated identity probabilities. OCR-only outcomes cannot create membership.
- Email confirmation proves control of an email address only. It is independent from university identity and membership decisions.
- Email-verification link delivery requires SMTP configuration. Membership progress and decision notices are in-app only and are available from the student notification endpoint.

## Components and lifecycle

1. A signed-in student selects an active institution/department and submits a student identifier plus one evidence file. The API validates the form, file size, extension, declared MIME, file signature and (in production) antivirus scan before writing bytes.
2. Evidence is written with mode `0600` below `EVIDENCE_DIR` under an opaque UUID key. It is never served from the public `/uploads` static directory and no public URL or storage key is returned to students.
3. Application metadata, checksums, evidence metadata, an initial durable job, audit event and an in-app notification are committed transactionally. Existing partial unique indexes protect duplicate open applications and duplicate active jobs.
4. A leased database worker processes queued jobs. It runs OCR where supported, records minimized field results, compares extracted hints to submitted details, then checks for an enabled and explicitly authorized provider configuration.
5. With no authorized source, the application gets a `SOURCE_UNAVAILABLE` attempt and enters manual review. Provider matches and conflicts remain reviewable. Synthetic provider output is marked `synthetic: true` and is never authoritative.
6. An admin must have both the `ADMIN` role and a row in `InstitutionAdminScope` for the application's institution. The server applies this condition to queues, details, evidence retrieval, decisions and recovery. Approval creates or transitions the membership using the existing Stage 2A membership integrity relations, and links it back through the existing composite foreign key. A decision attempt and audit record preserve reviewer identity, reason code and timestamp.
7. Students can track their own status, request email verification, replace evidence only after a resubmission request, withdraw an open application, and read in-app updates. Application responses do not contain the submitted student identifier or storage paths.

## Database deployment

Migrations are additive; no historical migration is edited:

- `20261220130000_phase3_stage2b_verification_system`: institution review scopes and source configuration (both default-deny).
- `20261220140000_phase3_stage2b_email_verification`: optional email-verification timestamp and hashed, expiring, one-use tokens.

Before deploy, back up the target database and confirm the selected `DATABASE_URL` points to the intended environment. Deploy with the normal release pipeline / `prisma migrate deploy`. Do not run `migrate dev` against a shared or production database. Fresh installs use the full ordered migration directory. The application will not grant scopes or enable providers from seed data.

The runtime scope provisioning is an elevated deployment operation, not an API available to ordinary admins (avoids self-grant/privilege escalation). After separately validating the operator and institution, provision an authorized reviewer using a privileged database role, substituting actual UUIDs:

```sql
INSERT INTO "InstitutionAdminScope" ("userId", "institutionId")
SELECT u.id, i.id
FROM "User" u CROSS JOIN "Institution" i
WHERE u.id = '<reviewer-user-uuid>'::uuid
  AND i.id = '<institution-uuid>'::uuid
  AND EXISTS (SELECT 1 FROM "UserRole" r WHERE r."userId" = u.id AND r.role = 'ADMIN')
ON CONFLICT ("userId", "institutionId") DO NOTHING;
```

Removing access is also an explicit privileged operation; keep reviewer/audit identity rows for historic decisions. The application cannot create a scope itself.

## Private storage, scanning and retention

Set `STUDENT_ID_ENCRYPTION_KEY` to a stable, secret-manager-held base64url encoding of exactly 32 random bytes (for local development, generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). New student identifiers and OCR-extracted field values are AES-256-GCM encrypted at rest in application/attempt fields; only a scoped admin's review detail decrypts OCR values. The worker decrypts submitted identifiers only in memory. Losing/rotating this key without a re-encryption plan makes identifiers unreadable. The app fails closed for new submissions if the key is missing or invalid.

Set `EVIDENCE_DIR` to a dedicated persistent path **outside the web root and outside the repository** (prefer an absolute path on an encrypted volume). Restrict directory permissions to the API/worker service account, use encrypted backups, and never mount this directory as a static asset or object-store public bucket. Multi-instance deployments must use shared private storage or a private object-store adapter that preserves the same authorization behavior; the shipped implementation is local filesystem only.

- Default maximum evidence size is 8 MiB; the configured value is capped at 10 MiB.
- JPEG, PNG, WebP and PDF are accepted only when the submitted extension and content signature agree. Downloads use attachment disposition and `nosniff`.
- Set `CLAMSCAN_BIN` to a trusted ClamAV `clamscan` executable in production. Production uploads fail closed when scanning is not configured, unavailable or inconclusive. Development skips AV if unset. Keep the scanner signature database current and monitor scanner health.
- OCR uses the `tesseract` executable (`TESSERACT_BIN` can override its path) for supported image files; accepted PDFs currently go directly to manual review. If OCR is unavailable, unsupported or timed out, the record is referred to review/resubmission. Temporary OCR/scan copies use private temporary directories and are removed after processing.
- `EVIDENCE_RETENTION_DAYS` defaults to 365 and is bounded to 30–3650 days. A worker sweep deletes bytes only for terminal applications older than the cutoff; metadata/checksum/status rows remain for audit. Review your retention period against institutional policy before production.
- Back up the database and evidence volume as a coordinated set. Restoring metadata without corresponding private bytes must not expose evidence; missing content is handled as unavailable.

## Worker operation and monitoring

The API process runs a worker by default. `GET /health/verification` returns aggregate queue counts and whether this process has the worker poller enabled; it exposes no application/student records. Use `VERIFICATION_WORKER_ENABLED=false` when deploying a separate worker process that loads the API module. Jobs use atomic conditional lease claims, 60-second leases, a 3-second poll, exponential backoff (capped at one hour), four attempts, recovery of expired leases and a `DEAD_LETTER` state. Exhausted jobs are surfaced in manual review. A scoped admin may recover failed/dead-letter jobs from the application review detail.

Monitor PostgreSQL availability, oldest pending/retry age, dead-letter count, worker process health, disk usage, storage errors, ClamAV health and SMTP delivery. `VerificationJob.lastError` is a generic sanitized message; application identifiers, file bytes, OCR transcript and credentials must not be logged. The worker is in-process by default, so deploy multiple instances only with shared PostgreSQL and private shared storage; database lease claims coordinate workers.

## Email ownership verification

Configure `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASSWORD`, `EMAIL_FROM`, and `WEB_URL` for SMTP delivery. Registration remains available for any syntactically valid email; email verification is optional and independent. Verification links are random one-use tokens stored only as SHA-256 digests and expire after 24 hours. Rate limits apply to token request and confirmation. Do not put tokens in application logs or analytics. A failure to configure SMTP does not assert that an email was verified; the UI shows an unverified state.

## Authorized provider integration contract

Implement a provider behind `InstitutionalVerificationProvider` in `src/verification/providers.ts`. An adapter must:

- Have a written legitimate data-access agreement and scoped credentials stored in a secrets manager (never `configuration` JSON or source control).
- Return normalized candidate records, explicit availability, opaque source reference, provider key and policy version. Never return raw payloads or credentials.
- Enforce per-source timeout, bounded retries, stable idempotency key and backoff; define source freshness, duplicate handling, conflicting record rules and inactive/graduated status semantics.
- Be activated only after an authorized operational owner provisions an `InstitutionalProviderConfig` with `enabled=true` and `authorized=true`. Defaults are false. Provider code must ignore an enabled-but-unauthorized source. The shipped app does not expose an API to self-authorize providers.
- Keep partial, ambiguous, duplicate, unavailable and policy-conflict results in manual review. Add provider contract tests and an outage/degraded-mode test before activation.
- Never promote OCR or synthetic test evidence to authoritative status. Do not scrape unofficial records or claim an integration that is not deployed.

No synthetic records are seeded into the database. In a disposable non-production development database only, a developer can explicitly enable the synthetic provider for one institution (replace the UUID and never run this in production):

```sql
INSERT INTO "InstitutionalProviderConfig" ("institutionId", "providerKey", "enabled", "authorized", "policyVersion", "timeoutMs", "maxRetries", "updatedAt")
VALUES ('<institution-uuid>'::uuid, 'synthetic', true, true, 'synthetic-v1', 5000, 1, CURRENT_TIMESTAMP)
ON CONFLICT ("institutionId", "providerKey") DO UPDATE SET "enabled" = true, "authorized" = true, "updatedAt" = CURRENT_TIMESTAMP;
```

This enables only the clearly marked test adapter; it does not insert or represent any real university data. `SyntheticInstitutionProvider` returns marked fixtures for controlled identifiers, and the decision path always retains manual review.

## API and user interfaces

Student endpoints (all require a student session unless stated otherwise):

- `GET /students/institutions`
- `GET /students/membership-applications`
- `POST /students/membership-applications` (`multipart/form-data`, fields `institutionId`, optional `departmentId`, `studentId`, `evidenceType`, `file`)
- `POST /students/membership-applications/:id/resubmit`
- `POST /students/membership-applications/:id/withdraw`
- `GET /students/membership-evidence/:evidenceId` (owner only)
- `GET /students/notifications`, `POST /students/notifications/:id/read`
- `GET /auth/email-verification/status`, `POST /auth/email-verification/request`, `POST /auth/email-verification/confirm`

Administrator routes are protected by the `ADMIN` role and institution-scope check:

- `GET /admin/membership-applications?status=REVIEW_REQUIRED`
- `GET /admin/membership-applications/:id`
- `GET /admin/membership-applications/:id/evidence/:evidenceId`
- `POST /admin/membership-applications/:id/decision` (`APPROVE`, `REJECT`, `RESUBMIT`, controlled reason code)
- `POST /admin/membership-applications/:id/recover-jobs`

All evidence retrieval responses are private, non-cacheable, attachment-only and ownership/scope checked. No client receives raw storage paths or public evidence URLs.

## Known external dependencies / limitations

- No official institution API, roster, import, or VFSTR data source is included. Authorized data access and credentials require an external agreement and implementation/validation of a provider adapter.
- Local storage is implemented; a private shared object-store adapter is needed for horizontally scaled production storage.
- Production AV requires ClamAV. OCR requires Tesseract for assistive extraction. Both are external system packages.
- Email link delivery requires institutional SMTP configuration. In-app notifications work without it.
- Institution reviewer scopes are assigned by privileged operations, not by the admin UI.
- CAPTCHA, identity document authenticity/forgery detection, institutional legal policy, and a formally approved evidence retention period remain deployment decisions.
