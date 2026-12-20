import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ListEventsQueryDto } from './dto/list-events.query.dto';
import {
  escapeLike,
  mapEventDetail,
  mapEventListItem,
  type EventDetail,
  type EventListItem,
  type EventListRow,
} from './event.mapper';

const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 50;
const FEATURED_LIMIT = 6;

const publicEventInclude = {
  category: true,
  venue: true,
  schedules: { orderBy: { startsAt: 'asc' as const }, take: 1 },
  ticketTypes: { orderBy: { price: 'asc' as const } },
};

const detailInclude = {
  category: true,
  venue: true,
  schedules: { orderBy: { startsAt: 'asc' as const } },
  ticketTypes: { orderBy: { price: 'asc' as const } },
};

export interface PaginatedEvents {
  items: EventListItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Public listing: only PUBLISHED events are ever returned.
   * Ordering by event date requires a join on EventSchedule (a to-many
   * relation Prisma cannot order by directly), so IDs are selected with a
   * parameterised raw query and hydrated through the typed client.
   */
  async list(query: ListEventsQueryDto): Promise<PaginatedEvents> {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    const sort = query.sort ?? 'date_asc';
    const where = this.publishedWhere(query);

    const ids = await this.selectPublishedIds(where, sort, pageSize, (page - 1) * pageSize);
    const [total, events] = await Promise.all([
      this.prisma.event.count({ where }),
      ids.length
        ? this.prisma.event.findMany({ where: { id: { in: ids } }, include: publicEventInclude })
        : Promise.resolve([] as EventListRow[]),
    ]);

    const byId = new Map<string, EventListRow>();
    for (const event of events) byId.set(event.id, event);
    const items = ids
      .map((id) => byId.get(id))
      .filter((event): event is EventListRow => Boolean(event))
      .map(mapEventListItem);

    return {
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  }

  async featured(): Promise<{ items: EventListItem[] }> {
    const ids = await this.selectPublishedIds(
      { status: 'PUBLISHED', featured: true },
      'date_asc',
      FEATURED_LIMIT,
      0,
    );
    if (!ids.length) return { items: [] };
    const events = await this.prisma.event.findMany({
      where: { id: { in: ids } },
      include: publicEventInclude,
    });
    const byId = new Map<string, EventListRow>();
    for (const event of events) byId.set(event.id, event);
    const items = ids
      .map((id) => byId.get(id))
      .filter((event): event is EventListRow => Boolean(event))
      .map(mapEventListItem);
    return { items };
  }

  async categories(): Promise<{
    items: Array<{ id: string; name: string; eventCount: number }>;
  }> {
    const groups = await this.prisma.eventCategory.findMany({
      select: {
        id: true,
        name: true,
        _count: { select: { events: { where: { status: 'PUBLISHED' } } } },
      },
      orderBy: { name: 'asc' },
    });
    return {
      items: groups.map((group) => ({
        id: group.id,
        name: group.name,
        eventCount: group._count.events,
      })),
    };
  }

  /** Detail lookup by UUID or slug. Drafts/cancelled events are invisible to the public. */
  async detail(identifier: string): Promise<{ event: EventDetail }> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier);
    const event = await this.prisma.event.findFirst({
      where: isUuid
        ? { id: identifier, status: 'PUBLISHED' }
        : { slug: identifier, status: 'PUBLISHED' },
      include: detailInclude,
    });
    if (!event) throw new NotFoundException('Event not found');
    return { event: mapEventDetail(event) };
  }

  private publishedWhere(query: ListEventsQueryDto): Prisma.EventWhereInput {
    const where: Prisma.EventWhereInput = { status: 'PUBLISHED' };
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.category) {
      where.category = { name: { equals: query.category, mode: 'insensitive' } };
    }
    const startsAt: Prisma.DateTimeFilter = {};
    if (query.upcoming) {
      const now = new Date();
      const from = query.from ? new Date(query.from) : null;
      startsAt.gte = from && from > now ? from : now;
    } else if (query.from) {
      startsAt.gte = new Date(query.from);
    }
    if (query.to) startsAt.lte = new Date(query.to);
    if (Object.keys(startsAt).length) {
      where.schedules = { some: { startsAt } };
    }
    return where;
  }

  /**
   * Select a page of published event IDs matching `where`, ordered by the
   * event schedule. The query is fully parameterised through Prisma's tagged
   * template (values are bound, never interpolated).
   */
  private async selectPublishedIds(
    where: Prisma.EventWhereInput,
    sort: 'date_asc' | 'date_desc' | 'newest',
    take: number,
    skip: number,
  ): Promise<string[]> {
    const { sql, values } = this.buildPublishedIdQuery(where, sort, take, skip);
    const rows = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(sql, ...values);
    return rows.map((row) => row.id);
  }

  private buildPublishedIdQuery(
    where: Prisma.EventWhereInput,
    sort: 'date_asc' | 'date_desc' | 'newest',
    take: number,
    skip: number,
  ): { sql: string; values: unknown[] } {
    const values: unknown[] = [];
    const conditions: string[] = [];

    if (where.status) {
      values.push(where.status);
      conditions.push(`e."status" = $${values.length}::"EventStatus"`);
    }
    if (where.featured) {
      conditions.push(`e."featured" = true`);
    }
    if (where.category && 'name' in where.category && where.category.name) {
      const name = (where.category.name as { equals: string }).equals;
      values.push(name);
      conditions.push(
        `EXISTS (SELECT 1 FROM "EventCategory" c WHERE c."id" = e."categoryId" AND lower(c."name") = lower($${values.length}))`,
      );
    }
    const or = where.OR as Array<Record<string, { contains?: string }>> | undefined;
    if (or?.length) {
      const clauses = or.map((clause) => {
        const field = 'title' in clause ? 'title' : 'description';
        const pattern = `%${escapeLike(clause[field].contains ?? '')}%`;
        values.push(pattern);
        return `e."${field}" ILIKE $${values.length}`;
      });
      conditions.push(`(${clauses.join(' OR ')})`);
    }
    const scheduleSome = (where.schedules as { some?: Prisma.EventScheduleWhereInput } | undefined)
      ?.some;
    if (scheduleSome) {
      const scheduleClauses: string[] = [];
      const startsAt = scheduleSome.startsAt as
        | { gte?: Date; lte?: Date }
        | undefined;
      if (startsAt?.gte) {
        values.push(startsAt.gte);
        scheduleClauses.push(`s."startsAt" >= $${values.length}`);
      }
      if (startsAt?.lte) {
        values.push(startsAt.lte);
        scheduleClauses.push(`s."startsAt" <= $${values.length}`);
      }
      if (scheduleClauses.length) {
        conditions.push(
          `EXISTS (SELECT 1 FROM "EventSchedule" s WHERE s."eventId" = e."id" AND ${scheduleClauses.join(' AND ')})`,
        );
      }
    }

    const orderBy =
      sort === 'newest'
        ? `e."createdAt" DESC`
        : sort === 'date_desc'
          ? `s0."startsAt" DESC, e."createdAt" DESC`
          : `s0."startsAt" ASC, e."createdAt" DESC`;

    values.push(take, skip);
    const sql = [
      `SELECT e."id" FROM "Event" e`,
      `INNER JOIN "EventSchedule" s0 ON s0."eventId" = e."id"`,
      conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
      `ORDER BY ${orderBy}`,
      `LIMIT $${values.length - 1} OFFSET $${values.length}`,
    ]
      .filter(Boolean)
      .join(' ');

    return { sql, values };
  }
}
