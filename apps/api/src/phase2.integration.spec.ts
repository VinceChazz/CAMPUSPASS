import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { registerUploads } from './uploads.setup';
import { configureApp } from './app.setup';
import * as request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from './app.module';
import { PrismaService } from './prisma.service';

/**
 * Phase 2 end-to-end API tests against a real PostgreSQL database.
 * Opt-in with RUN_DB_INTEGRATION=1 and a configured DATABASE_URL
 * (same convention as prisma.service.spec.ts).
 */
const enabled = process.env.RUN_DB_INTEGRATION === '1' && Boolean(process.env.DATABASE_URL);
const describeIf = enabled ? describe : describe.skip;

const SUFFIX = `it-${Date.now().toString(36)}`;
const ADMIN_EMAIL = `admin-${SUFFIX}@example.edu`;
const STUDENT_EMAIL = `student-${SUFFIX}@example.edu`;
const STAFF_EMAIL = `staff-${SUFFIX}@example.edu`;
const PASSWORD = 'IntegrationPass1!';

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describeIf('Phase 2 API integration', () => {
  let app: NestExpressApplication;
  let http: ReturnType<NestExpressApplication['getHttpServer']>;
  let prisma: PrismaService;
  let adminToken = '';
  let studentToken = '';
  let staffToken = '';
  const createdEventIds: string[] = [];
  const createdUserIds: string[] = [];

  const baseEvent = (overrides: Record<string, unknown> = {}) => ({
    title: `Integration Event ${SUFFIX}`,
    description: 'An event created by the phase 2 integration test suite for coverage.',
    categoryName: 'Workshops',
    venue: `Test Hall ${SUFFIX}`,
    startsAt: '2027-06-01T10:00:00.000Z',
    endsAt: '2027-06-01T16:00:00.000Z',
    maxCapacity: 50,
    ticketTypes: [{ name: 'General Admission', price: 100, quantity: 40 }],
    ...overrides,
  });

  const track = (id: string) => {
    createdEventIds.push(id);
    return id;
  };

  async function login(email: string): Promise<string> {
    const response = await request(http)
      .post('/auth/mobile/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    return response.body.accessToken as string;
  }

  async function createEvent(token: string, overrides: Record<string, unknown> = {}) {
    const response = await request(http)
      .post('/admin/events')
      .set('Authorization', `Bearer ${token}`)
      .send(baseEvent(overrides))
      .expect(201);
    track(response.body.event.id);
    return response.body.event;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    configureApp(app);
    registerUploads(app);
    await app.init();
    http = app.getHttpServer();
    prisma = app.get(PrismaService);

    // Controlled provisioning (no public route may assign privileged roles).
    const adminHash = await bcrypt.hash(PASSWORD, 4);
    const admin = await prisma.user.create({
      data: {
        email: ADMIN_EMAIL,
        passwordHash: adminHash,
        roles: { create: { role: 'ADMIN' } },
        profile: { create: { name: 'Integration Admin' } },
      },
    });
    createdUserIds.push(admin.id);

    const staff = await prisma.user.create({
      data: {
        email: STAFF_EMAIL,
        passwordHash: adminHash,
        roles: { create: { role: 'STAFF' } },
        profile: { create: { name: 'Integration Staff' } },
      },
    });
    createdUserIds.push(staff.id);

    // Student registers through the public API.
    const register = await request(http)
      .post('/auth/mobile/register')
      .send({ email: STUDENT_EMAIL, name: 'Integration Student', password: PASSWORD })
      .expect(201);
    studentToken = register.body.accessToken;
    createdUserIds.push(register.body.user.id);

    adminToken = await login(ADMIN_EMAIL);
    staffToken = await login(STAFF_EMAIL);
  });

  afterAll(async () => {
    try {
      if (createdEventIds.length) {
        await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } });
      }
      if (createdUserIds.length) {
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
    } finally {
      await app.close();
    }
  });

  // ─────────────────────────── Public read model ───────────────────────────

  describe('public events', () => {
    let publishedId = '';
    let publishedSlug = '';

    beforeAll(async () => {
      const event = await createEvent(adminToken, {
        title: `Public Visible ${SUFFIX}`,
        featured: true,
      });
      await request(http)
        .patch(`/admin/events/${event.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      publishedId = event.id;
      publishedSlug = event.slug;
    });

    it('lists only published events with capped pagination metadata', async () => {
      const response = await request(http).get('/events?pageSize=100').expect(200);
      expect(response.body.page).toBe(1);
      expect(response.body.pageSize).toBe(50); // server-side cap
      expect(Array.isArray(response.body.items)).toBe(true);
      expect(response.body.total).toBeGreaterThanOrEqual(response.body.items.length);
      expect(response.body.items.length).toBeLessThanOrEqual(50);
      for (const item of response.body.items) {
        expect(item.status).toBe('PUBLISHED');
      }
    });

    it('never leaks draft events through search', async () => {
      const draft = await createEvent(adminToken, { title: `Secret Draft ${SUFFIX}` });
      const search = await request(http)
        .get(`/events?search=${encodeURIComponent(`Secret Draft ${SUFFIX}`)}`)
        .expect(200);
      expect(search.body.total).toBe(0);
      expect(search.body.items).toHaveLength(0);

      await request(http).get(`/events/${draft.id}`).expect(404);
      await request(http).get(`/events/${draft.slug}`).expect(404);
    });

    it('never leaks cancelled events through the public list', async () => {
      const event = await createEvent(adminToken, { title: `Cancelled Public ${SUFFIX}` });
      await request(http)
        .patch(`/admin/events/${event.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      await request(http)
        .patch(`/admin/events/${event.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const search = await request(http)
        .get(`/events?search=${encodeURIComponent(`Cancelled Public ${SUFFIX}`)}`)
        .expect(200);
      expect(search.body.total).toBe(0);
      await request(http).get(`/events/${event.id}`).expect(404);
    });

    it('returns full detail for a published event by id and by slug', async () => {
      const byId = await request(http).get(`/events/${publishedId}`).expect(200);
      expect(byId.body.event.id).toBe(publishedId);
      expect(byId.body.event.ticketTypes.length).toBeGreaterThan(0);
      expect(byId.body.event.venue.name).toBeTruthy();
      expect(byId.body.event.schedules.length).toBeGreaterThan(0);

      const bySlug = await request(http).get(`/events/${publishedSlug}`).expect(200);
      expect(bySlug.body.event.id).toBe(publishedId);
    });

    it('404s unknown event ids', async () => {
      await request(http).get('/events/00000000-0000-4000-8000-000000000000').expect(404);
      await request(http).get('/events/not-a-real-slug').expect(404);
    });

    it('exposes the featured endpoint with only flagged published events', async () => {
      const response = await request(http).get('/events/featured').expect(200);
      for (const item of response.body.items) {
        expect(item.status).toBe('PUBLISHED');
        expect(item.featured).toBe(true);
      }
      expect(response.body.items.map((i: any) => i.id)).toContain(publishedId);
    });

    it('exposes categories with published-event counts', async () => {
      const response = await request(http).get('/events/categories').expect(200);
      expect(Array.isArray(response.body.items)).toBe(true);
      const workshop = response.body.items.find((c: any) => c.name === 'Workshops');
      expect(workshop).toBeDefined();
      expect(typeof workshop.eventCount).toBe('number');
    });

    it('rejects invalid query parameters', async () => {
      await request(http).get('/events?page=0').expect(400);
      await request(http).get('/events?sort=sideways').expect(400);
      await request(http).get('/events?from=not-a-date').expect(400);
    });
  });

  // ───────────────────────────── Authorization ─────────────────────────────

  describe('authorization on administrator endpoints', () => {
    it('rejects anonymous access with 401', async () => {
      await request(http).get('/admin/events').expect(401);
      await request(http).post('/admin/events').send(baseEvent()).expect(401);
      await request(http).get('/admin/events/stats').expect(401);
    });

    it('rejects STUDENT access with 403', async () => {
      await request(http)
        .get('/admin/events')
        .set('Authorization', `Bearer ${studentToken}`)
        .expect(403);
      await request(http)
        .post('/admin/events')
        .set('Authorization', `Bearer ${studentToken}`)
        .send(baseEvent())
        .expect(403);
      await request(http)
        .get('/admin/events/stats')
        .set('Authorization', `Bearer ${studentToken}`)
        .expect(403);
    });

    it('rejects STAFF access with 403', async () => {
      await request(http)
        .get('/admin/events')
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(403);
      await request(http)
        .post('/admin/events')
        .set('Authorization', `Bearer ${staffToken}`)
        .send(baseEvent())
        .expect(403);
      await request(http)
        .patch('/admin/events/00000000-0000-4000-8000-000000000000/publish')
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(403);
    });

    it('rejects malformed bearer tokens with 401', async () => {
      await request(http)
        .get('/admin/events')
        .set('Authorization', 'Bearer not-a-jwt')
        .expect(401);
    });
  });

  // ────────────────────────── Admin event lifecycle ────────────────────────

  describe('administrator event lifecycle', () => {
    it('creates a draft event with nested ticket types', async () => {
      const event = await createEvent(adminToken, { featured: true });
      expect(event.status).toBe('DRAFT');
      expect(event.ticketTypes).toHaveLength(1);
      expect(event.ticketTypes[0].price).toBe(100);
      expect(event.ticketTypes[0].capacity).toBe(40);
      expect(event.slug).toContain(SUFFIX.toLowerCase());

      // Draft must not be publicly visible.
      await request(http).get(`/events/${event.id}`).expect(404);
      const list = await request(http)
        .get(`/events?search=${encodeURIComponent(event.title)}`)
        .expect(200);
      expect(list.body.total).toBe(0);
    });

    it('rejects invalid event payloads with 400', async () => {
      const cases = [
        { maxCapacity: -5 },
        { maxCapacity: 0 },
        { ticketTypes: [] },
        { ticketTypes: [{ name: 'General', price: -1, quantity: 10 }] },
        { ticketTypes: [{ name: 'General', price: 10, quantity: 0 }] },
        { ticketTypes: [{ name: 'A', price: 10, quantity: 5 }, { name: 'A', price: 20, quantity: 5 }] },
        { startsAt: '2027-06-01T16:00:00.000Z', endsAt: '2027-06-01T10:00:00.000Z' },
        { registrationDeadline: '2027-07-01T00:00:00.000Z' },
        { title: 'x' },
        { description: 'short' },
        { status: 'PUBLISHED' }, // mass assignment attempt
      ];
      for (const overrides of cases) {
        const response = await request(http)
          .post('/admin/events')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(baseEvent(overrides));
        expect(response.status).toBe(400);
      }
    });

    it('supports free events (all ticket prices zero)', async () => {
      const event = await createEvent(adminToken, {
        title: `Free Workshop ${SUFFIX}`,
        ticketTypes: [{ name: 'Student Pass', price: 0, quantity: 30 }],
      });
      expect(event.ticketTypes[0].price).toBe(0);
      expect(event.ticketTypes[0].remaining).toBe(30);
    });

    it('publishes, appears publicly, unpublishes and hides again', async () => {
      const event = await createEvent(adminToken, { title: `Lifecycle Event ${SUFFIX}` });

      const published = await request(http)
        .patch(`/admin/events/${event.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(published.body.event.status).toBe('PUBLISHED');

      const publicView = await request(http).get(`/events/${event.id}`).expect(200);
      expect(publicView.body.event.status).toBe('PUBLISHED');

      const unpublished = await request(http)
        .patch(`/admin/events/${event.id}/unpublish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(unpublished.body.event.status).toBe('DRAFT');
      await request(http).get(`/events/${event.id}`).expect(404);
    });

    it('refuses to publish events missing schedule, tickets or capacity', async () => {
      const noSchedule = await createEvent(adminToken, { title: `No Schedule ${SUFFIX}` });
      await prisma.eventSchedule.deleteMany({ where: { eventId: noSchedule.id } });
      const scheduleResponse = await request(http)
        .patch(`/admin/events/${noSchedule.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      const noTickets = await createEvent(adminToken, { title: `No Tickets ${SUFFIX}` });
      await prisma.ticketType.deleteMany({ where: { eventId: noTickets.id } });
      await request(http)
        .patch(`/admin/events/${noTickets.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      const zeroCapacity = await createEvent(adminToken, { title: `Zero Capacity ${SUFFIX}` });
      await prisma.event.update({ where: { id: zeroCapacity.id }, data: { maxCapacity: 0 } });
      await request(http)
        .patch(`/admin/events/${zeroCapacity.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);

      expect(scheduleResponse.body.message).toMatch(/schedule|date/i);
    });

    it('cancels events and blocks republishing or editing them', async () => {
      const event = await createEvent(adminToken, { title: `Cancel Event ${SUFFIX}` });
      await request(http)
        .patch(`/admin/events/${event.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      const cancelled = await request(http)
        .patch(`/admin/events/${event.id}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(cancelled.body.event.status).toBe('CANCELLED');
      await request(http).get(`/events/${event.id}`).expect(404);

      await request(http)
        .patch(`/admin/events/${event.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);
      await request(http)
        .patch(`/admin/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ title: 'Trying to edit a cancelled event' })
        .expect(409);
    });

    it('updates event fields and replaces ticket lineups safely', async () => {
      const event = await createEvent(adminToken, { title: `Editable Event ${SUFFIX}` });
      const updated = await request(http)
        .patch(`/admin/events/${event.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          title: `Editable Event Renamed ${SUFFIX}`,
          maxCapacity: 120,
          ticketTypes: [
            { name: 'General Admission', price: 150, quantity: 100 },
            { name: 'VIP', price: 400, quantity: 20 },
          ],
        })
        .expect(200);
      expect(updated.body.event.title).toBe(`Editable Event Renamed ${SUFFIX}`);
      expect(updated.body.event.maxCapacity).toBe(120);
      expect(updated.body.event.ticketTypes).toHaveLength(2);
      // Existing ticket matched by name keeps its id and soldCount.
      const general = updated.body.event.ticketTypes.find((t: any) => t.name === 'General Admission');
      expect(general.price).toBe(150);
      expect(general.capacity).toBe(100);
      expect(general.soldCount).toBe(0);
    });

    it('deletes draft events and refuses to delete published ones', async () => {
      const draft = await createEvent(adminToken, { title: `Deletable Draft ${SUFFIX}` });
      await request(http)
        .delete(`/admin/events/${draft.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      await request(http)
        .get('/admin/events/' + draft.id)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);

      const published = await createEvent(adminToken, { title: `Protected Event ${SUFFIX}` });
      await request(http)
        .patch(`/admin/events/${published.id}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const response = await request(http)
        .delete(`/admin/events/${published.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(409);
      expect(response.body.message).toMatch(/draft/i);
    });

    it('404s unknown event ids for detail and mutations', async () => {
      const missing = '00000000-0000-4000-8000-000000000001';
      await request(http)
        .get(`/admin/events/${missing}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
      await request(http)
        .patch(`/admin/events/${missing}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
      await request(http)
        .delete(`/admin/events/${missing}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404);
      await request(http)
        .get('/admin/events/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('lists admin events with search, status filter and pagination', async () => {
      await createEvent(adminToken, { title: `Searchable Admin ${SUFFIX}` });
      const response = await request(http)
        .get(`/admin/events?search=${encodeURIComponent(`Searchable Admin ${SUFFIX}`)}&status=DRAFT`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(response.body.total).toBeGreaterThanOrEqual(1);
      for (const item of response.body.items) {
        expect(item.status).toBe('DRAFT');
      }

      const page = await request(http)
        .get('/admin/events?page=1&pageSize=2')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(page.body.items.length).toBeLessThanOrEqual(2);
      expect(page.body.pageSize).toBe(2);

      await request(http)
        .get('/admin/events?status=NOT_A_STATUS')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
    });

    it('serves overview statistics computed from the database', async () => {
      const response = await request(http)
        .get('/admin/events/stats')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      const stats = response.body;
      for (const key of ['total', 'published', 'draft', 'cancelled', 'totalCapacity', 'upcoming']) {
        expect(typeof stats[key]).toBe('number');
        expect(stats[key]).toBeGreaterThanOrEqual(0);
      }
      expect(Object.keys(stats)).not.toContain('revenue');
      expect(Object.keys(stats)).not.toContain('bookings');
      expect(stats.total).toBe(stats.published + stats.draft + stats.cancelled + stats.completed);
    });
  });

  // ───────────────────────────── Poster uploads ────────────────────────────

  describe('poster uploads', () => {
    let eventId = '';

    beforeAll(async () => {
      const event = await createEvent(adminToken, { title: `Poster Event ${SUFFIX}` });
      eventId = event.id;
    });

    it('stores a valid PNG and serves it from /uploads', async () => {
      const response = await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG_1PX, { filename: 'poster.png', contentType: 'image/png' })
        .expect(201);
      expect(response.body.posterUrl).toMatch(/^\/uploads\/[0-9a-f-]{36}\.png$/);

      const stored = await request(http).get(response.body.posterUrl).expect(200);
      expect(stored.headers['content-type']).toContain('image/png');
    });

    it('rejects non-image content types', async () => {
      const response = await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from('definitely not an image'), {
          filename: 'notes.txt',
          contentType: 'text/plain',
        })
        .expect(400);
      expect(response.body.message).toMatch(/PNG, JPEG or WebP/);
    });

    it('rejects files whose content does not match an image signature', async () => {
      await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from('fake image bytes, not really a png at all'), {
          filename: 'fake.png',
          contentType: 'image/png',
        })
        .expect(400);
    });

    it('rejects oversized posters with 413', async () => {
      const oversized = Buffer.alloc(6 * 1024 * 1024, 0x89);
      oversized.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
      await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', oversized, { filename: 'big.png', contentType: 'image/png' })
        .expect(413);
    });

    it('rejects missing files and unauthorized uploads', async () => {
      await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400);
      await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${studentToken}`)
        .attach('file', PNG_1PX, { filename: 'poster.png', contentType: 'image/png' })
        .expect(403);
    });

    it('removes posters on request', async () => {
      const upload = await request(http)
        .post(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', PNG_1PX, { filename: 'poster.png', contentType: 'image/png' })
        .expect(201);
      await request(http)
        .delete(`/admin/events/${eventId}/poster`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      await request(http).get(upload.body.posterUrl).expect(404);
    });
  });

  // ─────────────────────────── Student dashboard ───────────────────────────

  describe('student account endpoints', () => {
    it('returns the authenticated student profile with empty booking history', async () => {
      const response = await request(http)
        .get('/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .expect(200);
      expect(response.body.account.email).toBe(STUDENT_EMAIL);
      expect(response.body.account.roles).toEqual(['STUDENT']);
      expect(response.body.profile.name).toBe('Integration Student');
      expect(response.body.bookings).toEqual([]);
      expect(response.body.tickets).toEqual([]);
      expect(response.body.account).not.toHaveProperty('passwordHash');
    });

    it('updates profile name and phone only', async () => {
      const response = await request(http)
        .patch('/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ name: 'Renamed Student', phone: '+91 9000000000' })
        .expect(200);
      expect(response.body.profile).toEqual({ name: 'Renamed Student', phone: '+91 9000000000' });
    });

    it('rejects mass-assignment attempts and empty patches', async () => {
      await request(http)
        .patch('/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ roles: ['ADMIN'] })
        .expect(400);
      await request(http)
        .patch('/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({})
        .expect(400);
      await request(http)
        .patch('/students/me')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ phone: 'not a phone' })
        .expect(400);
    });

    it('is closed to anonymous users and to admins/staff', async () => {
      await request(http).get('/students/me').expect(401);
      await request(http)
        .get('/students/me')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(403);
      await request(http)
        .get('/students/me')
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(403);
    });
  });
});
