import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { AdminEventsService } from './admin-events.service';

const ACTOR = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function makeEventRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'test-event',
    title: 'Test Event',
    description: 'A description of the test event used across admin service tests.',
    posterUrl: null,
    bannerUrl: null,
    status: 'DRAFT',
    organizerId: 'organizer-1',
    access: 'INSTITUTION_ONLY',
    featured: false,
    maxCapacity: 100,
    registrationOpensAt: null,
    registrationDeadline: null,
    cancellationPolicy: null,
    rules: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    category: { id: 'cat-1', name: 'Workshops' },
    venue: { id: 'ven-1', name: 'Hall', address: null },
    schedules: [{ startsAt: new Date('2027-05-01T10:00:00.000Z'), endsAt: new Date('2027-05-01T13:00:00.000Z') }],
    ticketTypes: [
      { id: 'tt-1', name: 'General', description: null, price: 100, capacity: 80, soldCount: 0, salesStartsAt: null, salesEndsAt: null, createdAt: new Date() },
    ],
    _count: { bookings: 0, tickets: 0 },
    ...overrides,
  };
}

function makeService() {
  const tx = {
    event: { create: jest.fn(), update: jest.fn() },
    eventCategory: { upsert: jest.fn() },
    venue: { findFirst: jest.fn(), create: jest.fn() },
    eventSchedule: { create: jest.fn(), deleteMany: jest.fn() },
    ticketType: { create: jest.fn(), createMany: jest.fn(), update: jest.fn(), deleteMany: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma: any = {
    event: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
      aggregate: jest.fn(),
    },
    auditLog: { create: jest.fn() },
    $transaction: jest.fn(async (arg: any) => (typeof arg === 'function' ? arg(tx) : Promise.all(arg))),
  };
  const storage = { save: jest.fn(), removeByUrl: jest.fn() };
  const service = new AdminEventsService(prisma, storage as any);
  return { service, prisma, storage, tx };
}

describe('AdminEventsService authorization and lifecycle', () => {
  it('assigns the authenticated organizer on creation and defaults access', async () => {
    const { service, prisma, tx } = makeService();
    tx.eventCategory.upsert.mockResolvedValue({ id: 'cat-1', name: 'Workshops' });
    tx.venue.findFirst.mockResolvedValue({ id: 'ven-1', name: 'Hall', address: null });
    tx.event.create.mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Organizer Event',
      status: 'DRAFT',
    });
    prisma.event.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValue(makeEventRow({ organizerId: ACTOR }));

    await service.create(
      {
        title: 'Organizer Event',
        description: 'A sufficiently detailed description for an organizer event.',
        categoryName: 'Workshops',
        venue: 'Hall',
        startsAt: '2027-05-01T10:00:00.000Z',
        endsAt: '2027-05-01T13:00:00.000Z',
        maxCapacity: 100,
        ticketTypes: [{ name: 'General', price: 0, quantity: 100 }],
      },
      ACTOR,
      ACTOR,
    );

    expect(tx.event.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        organizerId: ACTOR,
        access: 'INSTITUTION_ONLY',
      }),
    }));
  });

  it('lists only an organizer own events and supports detail ownership', async () => {
    const { service, prisma } = makeService();
    prisma.event.count.mockResolvedValue(1);
    prisma.event.findMany.mockResolvedValue([makeEventRow({ organizerId: ACTOR })]);
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ organizerId: ACTOR }));

    await service.list({} as any, ACTOR);
    expect(prisma.event.count).toHaveBeenCalledWith({ where: { organizerId: ACTOR } });
    await expect(service.detail('11111111-1111-4111-8111-111111111111', ACTOR)).resolves.toBeDefined();
  });

  it('allows an organizer to update an owned event', async () => {
    const { service, prisma, tx } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ organizerId: ACTOR }));
    tx.event.update.mockResolvedValue(makeEventRow({ organizerId: ACTOR, access: 'OPEN_TO_ALL' }));
    await expect(
      service.update('11111111-1111-4111-8111-111111111111', { access: 'OPEN_TO_ALL' } as any, ACTOR, ACTOR),
    ).resolves.toBeDefined();
  });

  it('returns 404 for organizer operations on another organizer event', async () => {
    const { service, prisma, storage } = makeService();
    const otherEvent = makeEventRow({ organizerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
    prisma.event.findUnique.mockResolvedValue(otherEvent);

    await expect(
      service.update('11111111-1111-4111-8111-111111111111', { title: 'Hijack' }, ACTOR, ACTOR),
    ).rejects.toMatchObject({ status: 404 });
    await expect(service.publish('id', ACTOR, ACTOR)).rejects.toMatchObject({ status: 404 });
    await expect(service.cancel('id', ACTOR, ACTOR)).rejects.toMatchObject({ status: 404 });
    await expect(service.remove('id', ACTOR, ACTOR)).rejects.toMatchObject({ status: 404 });
    await expect(
      service.setPoster('id', { buffer: Buffer.from('png'), mimetype: 'image/png' }, ACTOR),
    ).rejects.toMatchObject({ status: 404 });
    await expect(service.removePoster('id', ACTOR, ACTOR)).rejects.toMatchObject({ status: 404 });
    expect(storage.save).not.toHaveBeenCalled();
  });

  it('keeps global admin event operations enabled for ownerless events', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ organizerId: null }));
    prisma.event.update.mockResolvedValue({});

    await expect(service.detail('11111111-1111-4111-8111-111111111111')).resolves.toBeDefined();
    await expect(
      service.publish('11111111-1111-4111-8111-111111111111', ACTOR),
    ).resolves.toBeDefined();
  });
  it('throws 404 for unknown events on every mutation', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(null);
    await expect(service.publish('nope', ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.unpublish('nope', ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.cancel('nope', ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('nope', ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('nope', {}, ACTOR)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses to publish an event without a schedule', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ schedules: [] }));
    await expect(service.publish('id', ACTOR)).rejects.toMatchObject({ status: 400 });
    expect(prisma.event.update).not.toHaveBeenCalled();
  });

  it('refuses to publish an event without ticket types', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ ticketTypes: [] }));
    await expect(service.publish('id', ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses to publish an event with zero capacity', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ maxCapacity: 0 }));
    await expect(service.publish('id', ACTOR)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('publishes a valid draft and writes an audit entry', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow());
    prisma.event.update.mockResolvedValue({});
    await service.publish('11111111-1111-4111-8111-111111111111', ACTOR);
    expect(prisma.event.update).toHaveBeenCalledWith({
      where: { id: '11111111-1111-4111-8111-111111111111' },
      data: { status: 'PUBLISHED' },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'EVENT_PUBLISH', actorId: ACTOR }) }),
    );
  });

  it('blocks publishing a cancelled event', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ status: 'CANCELLED' }));
    await expect(service.publish('id', ACTOR)).rejects.toBeInstanceOf(ConflictException);
  });

  it('cancels a published event and blocks later edits', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ status: 'PUBLISHED' }));
    prisma.event.update.mockResolvedValue({});
    await service.cancel('11111111-1111-4111-8111-111111111111', ACTOR);
    expect(prisma.event.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'CANCELLED' } }),
    );

    prisma.event.findUnique.mockResolvedValue(makeEventRow({ status: 'CANCELLED' }));
    await expect(service.update('id', { title: 'New' }, ACTOR)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('only deletes drafts, and never events with bookings', async () => {
    const { service, prisma } = makeService();

    prisma.event.findUnique.mockResolvedValue(makeEventRow({ status: 'PUBLISHED' }));
    await expect(service.remove('id', ACTOR)).rejects.toMatchObject({ status: 409 });

    prisma.event.findUnique.mockResolvedValue(
      makeEventRow({ _count: { bookings: 3, tickets: 3 } }),
    );
    await expect(service.remove('id', ACTOR)).rejects.toMatchObject({ status: 409 });
    expect(prisma.event.delete).not.toHaveBeenCalled();

    prisma.event.findUnique.mockResolvedValue(makeEventRow());
    const result = await service.remove('11111111-1111-4111-8111-111111111111', ACTOR);
    expect(result.deleted).toBe(true);
    expect(prisma.event.delete).toHaveBeenCalled();
  });

  it('rejects updates that shrink ticket capacity below sold counts', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(
      makeEventRow({
        ticketTypes: [{ id: 'tt-1', name: 'General', price: 100, capacity: 80, soldCount: 50 }],
      }),
    );
    await expect(
      service.update('id', { ticketTypes: [{ name: 'General', price: 100, quantity: 10 }] }, ACTOR),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('refuses to remove a ticket type that has sold tickets', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(
      makeEventRow({
        ticketTypes: [{ id: 'tt-1', name: 'General', price: 100, capacity: 80, soldCount: 1 }],
      }),
    );

    await expect(
      service.update('id', { ticketTypes: [{ name: 'VIP', price: 200, quantity: 20 }] }, ACTOR),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects duplicate ticket names within one event', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow());
    await expect(
      service.update(
        'id',
        {
          ticketTypes: [
            { name: 'General', price: 100, quantity: 10 },
            { name: 'general', price: 50, quantity: 10 },
          ],
        },
        ACTOR,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects end dates that precede start dates', async () => {
    const { service, prisma } = makeService();
    prisma.event.findUnique.mockResolvedValue(null);
    await expect(
      service.create(
        {
          title: 'Valid Title',
          description: 'A description that is long enough to pass validation.',
          categoryName: 'Workshops',
          venue: 'Hall',
          startsAt: '2027-05-01T13:00:00.000Z',
          endsAt: '2027-05-01T10:00:00.000Z',
          maxCapacity: 10,
          ticketTypes: [{ name: 'General', price: 0, quantity: 10 }],
        } as any,
        ACTOR,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('stores posters through the storage abstraction and replaces old files', async () => {
    const { service, prisma, storage } = makeService();
    prisma.event.findUnique.mockResolvedValue(makeEventRow({ posterUrl: '/uploads/old.png' }));
    storage.save.mockResolvedValue({ url: '/uploads/new.png', contentType: 'image/png', size: 10 });
    storage.removeByUrl.mockResolvedValue(undefined);
    prisma.event.update.mockResolvedValue({});

    const result = await service.setPoster('11111111-1111-4111-8111-111111111111', {
      buffer: Buffer.from('png'),
      mimetype: 'image/png',
    });
    expect(result.posterUrl).toBe('/uploads/new.png');
    expect(storage.removeByUrl).toHaveBeenCalledWith('/uploads/old.png');
    expect(prisma.event.update).toHaveBeenCalledWith({
      where: { id: '11111111-1111-4111-8111-111111111111' },
      data: { posterUrl: '/uploads/new.png' },
    });
  });

  it('computes overview stats from the database only', async () => {
    const { service, prisma } = makeService();
    prisma.event.count
      .mockResolvedValueOnce(10) // total
      .mockResolvedValueOnce(6) // published
      .mockResolvedValueOnce(3) // draft
      .mockResolvedValueOnce(1) // cancelled
      .mockResolvedValueOnce(0) // completed
      .mockResolvedValueOnce(5); // upcoming
    prisma.event.aggregate.mockResolvedValue({ _sum: { maxCapacity: 1234 } });

    const stats = await service.stats();
    expect(stats).toEqual({
      total: 10,
      published: 6,
      draft: 3,
      cancelled: 1,
      completed: 0,
      totalCapacity: 1234,
      upcoming: 5,
    });
    // No booking/revenue fields exist in the stats contract at all.
    expect(Object.keys(stats)).not.toContain('revenue');
    expect(Object.keys(stats)).not.toContain('bookings');
  });
});
