import { NotFoundException } from '@nestjs/common';
import { EventsService } from './events.service';
import { ListEventsQueryDto } from './dto/list-events.query.dto';

const schedule = { startsAt: new Date('2027-03-01T10:00:00.000Z'), endsAt: new Date('2027-03-01T13:00:00.000Z') };

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'spring-fest',
    title: 'Spring Fest',
    description: 'A long description of the spring festival celebration on campus.',
    posterUrl: null,
    bannerUrl: null,
    status: 'PUBLISHED',
    access: 'INSTITUTION_ONLY',
    featured: false,
    maxCapacity: 500,
    registrationOpensAt: null,
    registrationDeadline: null,
    cancellationPolicy: null,
    rules: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    category: { id: 'cat-1', name: 'Cultural Festivals' },
    venue: { id: 'ven-1', name: 'Main Auditorium', address: null },
    schedules: [schedule],
    ticketTypes: [
      { id: 'tt-1', name: 'General', description: null, price: 200, capacity: 400, soldCount: 50, salesStartsAt: null, salesEndsAt: null, createdAt: new Date() },
      { id: 'tt-2', name: 'VIP', description: null, price: 500, capacity: 100, soldCount: 0, salesStartsAt: null, salesEndsAt: null, createdAt: new Date() },
    ],
    ...overrides,
  };
}

describe('EventsService (public read model)', () => {
  let prisma: any;
  let service: EventsService;

  beforeEach(() => {
    prisma = {
      event: { count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
      eventCategory: { findMany: jest.fn() },
      $queryRawUnsafe: jest.fn(),
    };
    service = new EventsService(prisma);
  });

  it('only ever queries published events when listing', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.event.count.mockResolvedValue(0);
    await service.list(new ListEventsQueryDto());
    const where = prisma.event.count.mock.calls[0][0].where;
    expect(where.status).toBe('PUBLISHED');
    const [sql, ...values] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('e."status" = $1');
    expect(values).toContain('PUBLISHED');
  });

  it('applies search, category and upcoming filters as bound parameters', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.event.count.mockResolvedValue(0);
    const query = Object.assign(new ListEventsQueryDto(), {
      search: 'hackathon',
      category: 'Hackathons',
      upcoming: true,
    });
    await service.list(query);
    const [sql, ...values] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('ILIKE');
    expect(sql).toContain('EventCategory');
    expect(values).toContain('%hackathon%');
    expect(values).toContain('Hackathons');
    // search text never lands inside the SQL string itself
    expect(sql).not.toContain('hackathon');
  });

  it('maps ticket remaining counts, price floor and sold-out state', async () => {
    const event = makeEvent();
    prisma.$queryRawUnsafe.mockResolvedValue([{ id: event.id }]);
    prisma.event.count.mockResolvedValue(1);
    prisma.event.findMany.mockResolvedValue([event]);
    const result = await service.list(new ListEventsQueryDto());
    expect(result.total).toBe(1);
    const [item] = result.items;
    expect(item.access).toBe('INSTITUTION_ONLY');
    expect(item.priceFrom).toBe(200);
    expect(item.isFree).toBe(false);
    expect(item.ticketsRemaining).toBe(450);
    expect(item.soldOut).toBe(false);
    expect(item.startsAt).toBe('2027-03-01T10:00:00.000Z');
  });

  it('lists published events across access modes without viewer eligibility filters', async () => {
    const accessModes = ['INSTITUTION_ONLY', 'EXTERNAL_ALLOWED', 'OPEN_TO_ALL'];
    const events = accessModes.map((access, index) =>
      makeEvent({ id: `event-${index}`, slug: `event-${index}`, access }),
    );
    prisma.$queryRawUnsafe.mockResolvedValue(events.map(({ id }) => ({ id })));
    prisma.event.count.mockResolvedValue(events.length);
    prisma.event.findMany.mockResolvedValue(events);

    const result = await service.list(new ListEventsQueryDto());

    expect(result.items.map((item) => item.access)).toEqual(accessModes);
    expect(prisma.event.count.mock.calls[0][0].where).toEqual({ status: 'PUBLISHED' });
    const [sql] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('e."status" = $1');
    expect(sql).not.toMatch(/access/i);
  });

  it('flags free events where every ticket costs zero', async () => {
    const event = makeEvent({
      ticketTypes: [
        { id: 'tt-1', name: 'Student', description: null, price: 0, capacity: 10, soldCount: 0, salesStartsAt: null, salesEndsAt: null, createdAt: new Date() },
      ],
    });
    prisma.$queryRawUnsafe.mockResolvedValue([{ id: event.id }]);
    prisma.event.count.mockResolvedValue(1);
    prisma.event.findMany.mockResolvedValue([event]);
    const result = await service.list(new ListEventsQueryDto());
    expect(result.items[0].isFree).toBe(true);
    expect(result.items[0].priceFrom).toBe(0);
  });

  it('returns 404 for draft events and unknown ids', async () => {
    prisma.event.findFirst.mockResolvedValue(null);
    await expect(service.detail('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.detail('some-draft-slug')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.event.findFirst.mock.calls[0][0].where.status).toBe('PUBLISHED');
    expect(prisma.event.findFirst.mock.calls[1][0].where.slug).toBe('some-draft-slug');
  });

  it('looks up published detail by uuid or slug', async () => {
    prisma.event.findFirst.mockResolvedValue(makeEvent());
    const byId = await service.detail('11111111-1111-4111-8111-111111111111');
    expect(byId.event.title).toBe('Spring Fest');
    expect(byId.event.ticketTypes).toHaveLength(2);
    await service.detail('spring-fest');
    const where = prisma.event.findFirst.mock.calls[1][0].where;
    expect(where.slug).toBe('spring-fest');
    expect(where.status).toBe('PUBLISHED');
  });

  it('restricts featured events to flagged published events', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    await service.featured();
    const [sql, ...values] = prisma.$queryRawUnsafe.mock.calls[0];
    expect(sql).toContain('e."featured" = true');
    expect(values).toContain('PUBLISHED');
  });

  it('counts only published events per category', async () => {
    prisma.eventCategory.findMany.mockResolvedValue([
      { id: 'c1', name: 'Sports', _count: { events: 4 } },
    ]);
    const result = await service.categories();
    expect(result.items[0].eventCount).toBe(4);
    const [args] = prisma.eventCategory.findMany.mock.calls;
    expect(args[0].select._count.select.events.where.status).toBe('PUBLISHED');
  });

  it('caps page size to protect against oversized pages', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.event.count.mockResolvedValue(0);
    const query = Object.assign(new ListEventsQueryDto(), { pageSize: 10_000 });
    await service.list(query);
    const takeIndex = prisma.$queryRawUnsafe.mock.calls[0].length - 2;
    expect(prisma.$queryRawUnsafe.mock.calls[0][takeIndex]).toBeLessThanOrEqual(50);
  });
});
