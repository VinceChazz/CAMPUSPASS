import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcryptjs';
import * as request from 'supertest';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { PrismaService } from '../prisma.service';
import { AccountService } from './account.service';
import { CSRF_COOKIE, SESSION_COOKIE } from './auth.constants';

/**
 * Authentication, session and CSRF behaviour against a real PostgreSQL database.
 * Opt-in with RUN_DB_INTEGRATION=1 and a configured DATABASE_URL.
 */
const enabled = process.env.RUN_DB_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
const describeIf = enabled ? describe : describe.skip;

// These suites hash with production bcrypt cost (12), and a login for an unknown
// account also runs a cost-12 comparison (timing equaliser). That is roughly 300ms of
// CPU per attempt, so a sequence of ten attempts takes ~3.5s on a shared 2-vCPU box.
// Jest's default 5s test timeout then fails intermittently under CPU contention. Give
// the DB-backed suite explicit headroom; the production cost is unchanged.
jest.setTimeout(60_000);

const WEB = 'http://localhost:3000';
const PASSWORD = 'IntegrationPass1!';
const SUFFIX = `auth-${Date.now().toString(36)}`;
const email = (label: string) => `${label}-${SUFFIX}@example.edu`;

async function buildApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
  configureApp(app);
  await app.init();
  return app;
}

function cookieValue(setCookie: string[] | undefined, name: string): string {
  const match = (setCookie ?? []).find((line) => line.startsWith(`${name}=`));
  return match ? match.split(';')[0].slice(name.length + 1) : '';
}

async function cleanupCreatedUsers(prisma: PrismaService, createdUserIds: string[]): Promise<void> {
  if (!createdUserIds.length) return;

  // Registration starts email-token creation asynchronously. Wait for that
  // work to finish before deleting the scoped users and their tokens.
  await new Promise((resolve) => setTimeout(resolve, 500));

  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    await prisma.emailVerificationToken.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
    await new Promise((resolve) => setTimeout(resolve, 25));
    const remaining = await prisma.emailVerificationToken.count({
      where: { userId: { in: createdUserIds } },
    });
    if (!remaining) break;
  }

  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
}

describeIf('Authentication and sessions (PostgreSQL)', () => {
  const previousWebUrl = process.env.WEB_URL;
  let app: NestExpressApplication;
  let http: any;
  let prisma: PrismaService;
  let accounts: AccountService;
  const createdUserIds: string[] = [];

  async function makeAccount(label: string, role: 'ADMIN' | 'STUDENT') {
    const user = await prisma.user.create({
      data: {
        email: email(label),
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        roles: { create: { role } },
        profile: { create: { name: label } },
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  async function mobileLogin(address: string): Promise<string> {
    const response = await request(http).post('/auth/mobile/login').send({ email: address, password: PASSWORD }).expect(201);
    return response.body.accessToken as string;
  }

  beforeAll(async () => {
    process.env.WEB_URL = WEB;
    app = await buildApp();
    http = app.getHttpServer();
    prisma = app.get(PrismaService);
    accounts = app.get(AccountService);
  });

  afterAll(async () => {
    try {
      await cleanupCreatedUsers(prisma, createdUserIds);
    } finally {
      await app.close();
      process.env.WEB_URL = previousWebUrl;
    }
  });

  describe('web cookie sessions', () => {
    const webEmail = email('web');
    let session = '';
    let csrf = '';

    it('registers a web user: session is an httpOnly, Secure, SameSite=Strict cookie and no token is returned to JavaScript', async () => {
      const response = await request(http)
        .post('/auth/register')
        .send({ email: webEmail, name: 'Web Student', password: PASSWORD })
        .expect(201);
      createdUserIds.push(response.body.user.id);

      expect(response.body.accessToken).toBeUndefined();
      expect(response.body.user).toMatchObject({ email: webEmail, roles: ['STUDENT'] });
      const setCookie = response.headers['set-cookie'] as unknown as string[];
      const sessionCookie = setCookie.find((line) => line.startsWith(`${SESSION_COOKIE}=`)) ?? '';
      expect(sessionCookie).toMatch(/HttpOnly/i);
      expect(sessionCookie).toMatch(/Secure/i);
      expect(sessionCookie).toMatch(/SameSite=Strict/i);
      const csrfCookie = setCookie.find((line) => line.startsWith(`${CSRF_COOKIE}=`)) ?? '';
      expect(csrfCookie).not.toMatch(/HttpOnly/i);
      expect(csrfCookie).toMatch(/SameSite=Strict/i);
      session = cookieValue(setCookie, SESSION_COOKIE);
      csrf = cookieValue(setCookie, CSRF_COOKIE);
      expect(session).toBeTruthy();
      expect(csrf).toMatch(/^[0-9a-f]{64}$/);
    });

    it('restores the session on reload through GET /auth/me and rejects anonymous callers', async () => {
      const me = await request(http).get('/auth/me').set('Cookie', `${SESSION_COOKIE}=${session}`).expect(200);
      expect(me.body.user).toMatchObject({ email: webEmail, roles: ['STUDENT'] });
      await request(http).get('/auth/me').expect(401);
    });

    it('requires the CSRF double-submit token for cookie-authenticated writes', async () => {
      const cookies = `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`;
      await request(http).patch('/students/me').set('Cookie', cookies).send({ name: 'Renamed' }).expect(403);
      await request(http)
        .patch('/students/me')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', 'not-the-token')
        .send({ name: 'Renamed' })
        .expect(403);
      const ok = await request(http)
        .patch('/students/me')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrf)
        .send({ name: 'Renamed' })
        .expect(200);
      expect(ok.body.profile.name).toBe('Renamed');
    });

    it('blocks cross-origin writes even when the cookie and CSRF token are present', async () => {
      const cookies = `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`;
      await request(http)
        .patch('/students/me')
        .set('Cookie', cookies)
        .set('X-CSRF-Token', csrf)
        .set('Origin', 'https://evil.example')
        .send({ name: 'Hijacked' })
        .expect(403);
    });

    it('logout clears both cookies so the browser drops the session', async () => {
      const cookies = `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`;
      const response = await request(http).post('/auth/logout').set('Cookie', cookies).expect(204);
      const cleared = (response.headers['set-cookie'] as unknown as string[]).join(' | ');
      expect(cleared).toMatch(new RegExp(`${SESSION_COOKIE}=;`));
      expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
    });
  });

  describe('mobile bearer tokens', () => {
    it('returns a bearer token for mobile registration and login without setting cookies', async () => {
      const address = email('mobile');
      const register = await request(http)
        .post('/auth/mobile/register')
        .send({ email: address, name: 'Mobile Student', password: PASSWORD })
        .expect(201);
      createdUserIds.push(register.body.user.id);
      expect(register.body.accessToken).toEqual(expect.any(String));
      expect(register.headers['set-cookie']).toBeUndefined();

      const token = await mobileLogin(address);
      const profile = await request(http)
        .patch('/students/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ phone: '+91 98765 43210' })
        .expect(200);
      expect(profile.body.profile.phone).toBe('+91 98765 43210');
    });
  });

  describe('session revocation', () => {
    it('profile edits do not revoke sessions (they write UserProfile, not the User row that carries the session version)', async () => {
      const user = await makeAccount('profile-edit', 'STUDENT');
      const token = await mobileLogin(user.email);
      const before = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { updatedAt: true } });
      await request(http)
        .patch('/students/me')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Renamed Student', phone: '+911234567890' })
        .expect(200);
      const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { updatedAt: true } });
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      await request(http).get('/students/me').set('Authorization', `Bearer ${token}`).expect(200);
    });

    it('logout-all invalidates bearer and cookie sessions on their next request', async () => {
      const address = email('revoke-all');
      const user = await makeAccount('revoke-all', 'STUDENT');
      expect(user.email).toBe(address);
      const token = await mobileLogin(address);
      const web = await request(http).post('/auth/login').send({ email: address, password: PASSWORD }).expect(201);
      const session = cookieValue(web.headers['set-cookie'] as unknown as string[], SESSION_COOKIE);
      const csrf = cookieValue(web.headers['set-cookie'] as unknown as string[], CSRF_COOKIE);

      await request(http).get('/auth/me').set('Authorization', `Bearer ${token}`).expect(200);
      await request(http)
        .post('/auth/logout-all')
        .set('Cookie', `${SESSION_COOKIE}=${session}; ${CSRF_COOKIE}=${csrf}`)
        .set('X-CSRF-Token', csrf)
        .expect(204);

      const bearer = await request(http).get('/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
      expect(bearer.body.message).toBe('Session has been revoked');
      await request(http).get('/auth/me').set('Cookie', `${SESSION_COOKIE}=${session}`).expect(401);
    });

    it('a role change takes effect immediately: the demoted admin is locked out and the new role is enforced', async () => {
      const admin = await makeAccount('demoted-admin', 'ADMIN');
      const token = await mobileLogin(admin.email);
      await request(http).get('/admin/events/stats').set('Authorization', `Bearer ${token}`).expect(200);

      await accounts.setRoles(admin.id, ['STUDENT']);

      await request(http).get('/admin/events/stats').set('Authorization', `Bearer ${token}`).expect(401);
      const fresh = await mobileLogin(admin.email);
      await request(http).get('/admin/events/stats').set('Authorization', `Bearer ${fresh}`).expect(403);
      await request(http).get('/students/me').set('Authorization', `Bearer ${fresh}`).expect(200);
    });

    it('deactivating an account (no roles) blocks login and invalidates existing tokens', async () => {
      const student = await makeAccount('deactivated', 'STUDENT');
      const token = await mobileLogin(student.email);

      await accounts.setRoles(student.id, []);

      await request(http).get('/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
      await request(http)
        .post('/auth/mobile/login')
        .send({ email: student.email, password: PASSWORD })
        .expect(403);
    });
  });

  describe('concurrent registration', () => {
    it('lets exactly one of two simultaneous registrations for the same email succeed, the other gets a clean 409', async () => {
      const address = email('race');
      const attempt = () =>
        request(http).post('/auth/mobile/register').send({ email: address, name: 'Racer', password: PASSWORD });
      const [first, second] = await Promise.all([attempt(), attempt()]);
      const statuses = [first.status, second.status].sort();
      expect(statuses).toEqual([201, 409]);
      const loser = first.status === 409 ? first : second;
      createdUserIds.push((first.status === 201 ? first : second).body.user.id);
      expect(JSON.stringify(loser.body)).not.toMatch(/Prisma|P2002|constraint|users?\b.*email/i);
      expect(loser.body.message).toBe('An account with this email already exists');
    });
  });
});

describeIf('Authentication rate limits (PostgreSQL)', () => {
  let app: NestExpressApplication;
  let http: any;
  const createdUserIds: string[] = [];
  const address = `ratelimit-${SUFFIX}@example.edu`;

  beforeAll(async () => {
    app = await buildApp();
    http = app.getHttpServer();
  });

  afterAll(async () => {
    try {
      await cleanupCreatedUsers(app.get(PrismaService), createdUserIds);
    } finally {
      await app.close();
    }
  });

  // Runs `fn` against an app whose trusted-proxy list is `trusted`, then restores the env.
  async function withTrustedProxies<T>(trusted: string | undefined, fn: (server: any) => Promise<T>): Promise<T> {
    const previous = process.env.TRUSTED_PROXIES;
    if (trusted === undefined) delete process.env.TRUSTED_PROXIES;
    else process.env.TRUSTED_PROXIES = trusted;
    const instance = await buildApp();
    try {
      return await fn(instance.getHttpServer());
    } finally {
      await instance.close();
      if (previous === undefined) delete process.env.TRUSTED_PROXIES;
      else process.env.TRUSTED_PROXIES = previous;
    }
  }

  async function makeVictim(label: string) {
    const prisma = app.get(PrismaService);
    const user = await prisma.user.create({
      data: {
        email: `${label}-${SUFFIX}@example.edu`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        roles: { create: { role: 'STUDENT' } },
        profile: { create: { name: label } },
      },
    });
    createdUserIds.push(user.id);
    return user;
  }

  it('ignores a forged X-Forwarded-For from a peer that is not a trusted proxy (per-IP limit still applies)', async () => {
    // The test socket is 127.0.0.1, which is NOT on this list, so the header must be ignored.
    await withTrustedProxies('10.9.9.9', async (server) => {
      // Distinct non-existent accounts, so only the per-IP limiter can trip.
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await request(server)
          .post('/auth/mobile/login')
          .set('X-Forwarded-For', `203.0.113.${attempt + 1}`)
          .send({ email: `spoof-${attempt}-${SUFFIX}@example.edu`, password: 'WrongPass123!' })
          .expect(401);
      }
      await request(server)
        .post('/auth/mobile/login')
        .set('X-Forwarded-For', '198.51.100.250')
        .send({ email: `spoof-final-${SUFFIX}@example.edu`, password: 'WrongPass123!' })
        .expect(429);
    });
  });

  it('keeps independent budgets for distinct client IPs behind a trusted proxy', async () => {
    const attacker = await makeVictim('attacked');
    const bystander = await makeVictim('bystander');
    await withTrustedProxies('127.0.0.1', async (server) => {
      // Client A exhausts its per-IP budget (against a different account, so the per-account lock is not what trips).
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await request(server)
          .post('/auth/mobile/login')
          .set('X-Forwarded-For', '198.51.100.10')
          .send({ email: `spray-${attempt}-${SUFFIX}@example.edu`, password: 'WrongPass123!' })
          .expect(401);
      }
      await request(server)
        .post('/auth/mobile/login')
        .set('X-Forwarded-For', '198.51.100.10')
        .send({ email: attacker.email, password: PASSWORD })
        .expect(429);
      // Client B, a different IP, still logs in normally.
      await request(server)
        .post('/auth/mobile/login')
        .set('X-Forwarded-For', '198.51.100.20')
        .send({ email: bystander.email, password: PASSWORD })
        .expect(201);
    });
  });

  it('per-account lockout holds even when the client rotates forged X-Forwarded-For addresses', async () => {
    const victim = await makeVictim('victim');
    await withTrustedProxies('127.0.0.1', async (server) => {
      // The socket is trusted, so the header is honoured; rotating it must not reset the account lock.
      for (let attempt = 0; attempt < 10; attempt += 1) {
        await request(server)
          .post('/auth/mobile/login')
          .set('X-Forwarded-For', `203.0.113.${attempt + 1}`)
          .send({ email: victim.email, password: 'WrongPass123!' })
          .expect(401);
      }
      const blocked = await request(server)
        .post('/auth/mobile/login')
        .set('X-Forwarded-For', '198.51.100.99')
        .send({ email: victim.email, password: PASSWORD })
        .expect(429);
      expect(blocked.body.message).toMatch(/Too many failed sign-in attempts/);
    });
  });

  it('limits repeated login attempts per IP and returns 429 without revealing account state', async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(http).post('/auth/mobile/login').send({ email: address, password: 'WrongPass123!' }).expect(401);
    }
    const blocked = await request(http)
      .post('/auth/mobile/login')
      .send({ email: address, password: 'WrongPass123!' })
      .expect(429);
    expect(JSON.stringify(blocked.body)).not.toMatch(/exist|email|password/i);
  });

  it('keeps separate budgets per route, so a blocked login does not block registration', async () => {
    const response = await request(http)
      .post('/auth/mobile/register')
      .send({ email: `ratelimit-new-${SUFFIX}@example.edu`, name: 'Limited Route', password: PASSWORD })
      .expect(201);
    createdUserIds.push(response.body.user.id);
  });

  it('limits registrations per IP to five per hour', async () => {
    for (let index = 0; index < 4; index += 1) {
      const response = await request(http)
        .post('/auth/mobile/register')
        .send({ email: `burst-${index}-${SUFFIX}@example.edu`, name: 'Burst', password: PASSWORD });
      expect(response.status).toBe(201);
      createdUserIds.push(response.body.user.id);
    }
    await request(http)
      .post('/auth/mobile/register')
      .send({ email: `burst-blocked-${SUFFIX}@example.edu`, name: 'Burst', password: PASSWORD })
      .expect(429);
  });
});
