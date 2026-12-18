import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateEventDto, TicketTypeInputDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { ListAdminEventsQueryDto } from './dto/list-admin-events.query.dto';
import {
  mapEventDetail,
  mapEventListItem,
  slugify,
  type EventDetail,
  type EventListItem,
} from '../events/event.mapper';
import { StorageService } from '../storage/storage.service';

const detailInclude = {
  category: true,
  venue: true,
  schedules: { orderBy: { startsAt: 'asc' as const } },
  ticketTypes: { orderBy: { price: 'asc' as const } },
} satisfies Prisma.EventInclude;

const listInclude = {
  category: true,
  venue: true,
  schedules: { orderBy: { startsAt: 'asc' as const }, take: 1 },
  ticketTypes: { orderBy: { price: 'asc' as const } },
} satisfies Prisma.EventInclude;

type AdminEventDetailRow = Prisma.EventGetPayload<{ include: typeof detailInclude }>;

export interface AdminStats {
  total: number;
  published: number;
  draft: number;
  cancelled: number;
  completed: number;
  totalCapacity: number;
  upcoming: number;
}

@Injectable()
export class AdminEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  // ─────────────────────────────── Queries ───────────────────────────────

  async stats(): Promise<AdminStats> {
    const now = new Date();
    const [total, published, draft, cancelled, completed, capacity, upcoming] = await Promise.all([
      this.prisma.event.count(),
      this.prisma.event.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.event.count({ where: { status: 'DRAFT' } }),
      this.prisma.event.count({ where: { status: 'CANCELLED' } }),
      this.prisma.event.count({ where: { status: 'COMPLETED' } }),
      this.prisma.event.aggregate({ _sum: { maxCapacity: true } }),
      this.prisma.event.count({
        where: { status: 'PUBLISHED', schedules: { some: { startsAt: { gt: now } } } },
      }),
    ]);
    return {
      total,
      published,
      draft,
      cancelled,
      completed,
      totalCapacity: capacity._sum.maxCapacity ?? 0,
      upcoming,
    };
  }

  async list(query: ListAdminEventsQueryDto, organizerId?: string): Promise<{
    items: EventListItem[];
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  }> {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 15, 50);
    const where: Prisma.EventWhereInput = {};
    if (organizerId) where.organizerId = organizerId;
    if (query.status) where.status = query.status;
    if (query.category) {
      where.category = { name: { equals: query.category, mode: 'insensitive' } };
    }
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const orderBy: Prisma.EventOrderByWithRelationInput =
      query.sort === 'oldest' ? { createdAt: 'asc' } : { createdAt: 'desc' };

    const [total, events] = await Promise.all([
      this.prisma.event.count({ where }),
      this.prisma.event.findMany({
        where,
        include: listInclude,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: events.map(mapEventListItem),
      page,
      pageSize,
      total,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  }

  async detail(id: string, organizerId?: string): Promise<{ event: EventDetail }> {
    const event = await this.prisma.event.findUnique({ where: { id }, include: detailInclude });
    if (!event) throw new NotFoundException('Event not found');
    if (organizerId && event.organizerId !== organizerId) throw new NotFoundException('Event not found');
    return { event: mapEventDetail(event) };
  }

  // ─────────────────────────────── Writes ────────────────────────────────

  async create(dto: CreateEventDto, actorId: string, organizerId?: string): Promise<{ event: EventDetail }> {
    this.validateTicketInputs(dto.ticketTypes);
    this.validateEventDates({
      startsAt: dto.startsAt,
      endsAt: dto.endsAt,
      registrationOpensAt: dto.registrationOpensAt,
      registrationDeadline: dto.registrationDeadline,
    });

    const slug = await this.uniqueSlug(dto.title);

    const event = await this.prisma.$transaction(async (tx) => {
      const category = await tx.eventCategory.upsert({
        where: { name: dto.categoryName.trim() },
        update: {},
        create: { name: dto.categoryName.trim() },
      });
      const venue = await tx.venue.findFirst({
        where: { name: { equals: dto.venue.trim(), mode: 'insensitive' } },
      });
      const venueRow =
        venue ??
        (await tx.venue.create({
          data: { name: dto.venue.trim(), address: dto.venueAddress?.trim() || null },
        }));

      const created = await tx.event.create({
        data: {
          slug,
          title: dto.title.trim(),
          description: dto.description.trim(),
          status: 'DRAFT',
          organizerId: organizerId ?? null,
          access: dto.access ?? 'INSTITUTION_ONLY',
          categoryId: category.id,
          venueId: venueRow.id,
          maxCapacity: dto.maxCapacity,
          featured: dto.featured ?? false,
          registrationOpensAt: dto.registrationOpensAt ? new Date(dto.registrationOpensAt) : null,
          registrationDeadline: dto.registrationDeadline
            ? new Date(dto.registrationDeadline)
            : null,
          cancellationPolicy: dto.cancellationPolicy?.trim() || null,
          rules: dto.rules?.trim() || null,
        },
      });

      await tx.eventSchedule.create({
        data: {
          eventId: created.id,
          startsAt: new Date(dto.startsAt),
          endsAt: new Date(dto.endsAt),
        },
      });

      await tx.ticketType.createMany({
        data: dto.ticketTypes.map((ticket) => this.ticketTypeCreateInput(created.id, ticket)),
      });

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'EVENT_CREATE',
          entityType: 'Event',
          entityId: created.id,
          metadata: { title: created.title, status: created.status },
        },
      });

      return created;
    });

    return this.detail(event.id);
  }

  async update(id: string, dto: UpdateEventDto, actorId: string, organizerId?: string): Promise<{ event: EventDetail }> {
    const existing = await this.prisma.event.findUnique({
      where: { id },
      include: { schedules: { orderBy: { startsAt: 'asc' as const } }, ticketTypes: true },
    });
    if (!existing) throw new NotFoundException('Event not found');
    if (organizerId && existing.organizerId !== organizerId) throw new NotFoundException('Event not found');
    if (existing.status === 'CANCELLED') {
      throw new ConflictException('Cancelled events cannot be edited');
    }

    const startsAt = dto.startsAt ?? existing.schedules[0]?.startsAt.toISOString();
    const endsAt = dto.endsAt ?? existing.schedules[0]?.endsAt.toISOString();
    if (startsAt && endsAt) {
      this.validateEventDates({
        startsAt,
        endsAt,
        registrationOpensAt: dto.registrationOpensAt ?? existing.registrationOpensAt?.toISOString(),
        registrationDeadline:
          dto.registrationDeadline ?? existing.registrationDeadline?.toISOString(),
      });
    }

    if (dto.ticketTypes) this.validateTicketInputs(dto.ticketTypes, existing.ticketTypes);

    const updated = await this.prisma.$transaction(async (tx) => {
      let categoryId = existing.categoryId;
      let venueId = existing.venueId;

      if (dto.categoryName) {
        const category = await tx.eventCategory.upsert({
          where: { name: dto.categoryName.trim() },
          update: {},
          create: { name: dto.categoryName.trim() },
        });
        categoryId = category.id;
      }
      if (dto.venue) {
        const venue = await tx.venue.findFirst({
          where: { name: { equals: dto.venue.trim(), mode: 'insensitive' } },
        });
        const venueRow =
          venue ??
          (await tx.venue.create({
            data: { name: dto.venue.trim(), address: dto.venueAddress?.trim() || null },
          }));
        venueId = venueRow.id;
      }

      const event = await tx.event.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title.trim() }),
          ...(dto.description !== undefined && { description: dto.description.trim() }),
          ...(dto.maxCapacity !== undefined && { maxCapacity: dto.maxCapacity }),
          ...(dto.featured !== undefined && { featured: dto.featured }),
          ...(dto.access !== undefined && { access: dto.access }),
          ...(dto.registrationOpensAt !== undefined && {
            registrationOpensAt: dto.registrationOpensAt
              ? new Date(dto.registrationOpensAt)
              : null,
          }),
          ...(dto.registrationDeadline !== undefined && {
            registrationDeadline: dto.registrationDeadline
              ? new Date(dto.registrationDeadline)
              : null,
          }),
          ...(dto.cancellationPolicy !== undefined && {
            cancellationPolicy: dto.cancellationPolicy?.trim() || null,
          }),
          ...(dto.rules !== undefined && { rules: dto.rules?.trim() || null }),
          categoryId,
          venueId,
        },
      });

      if (dto.startsAt || dto.endsAt) {
        await tx.eventSchedule.deleteMany({ where: { eventId: id } });
        await tx.eventSchedule.create({
          data: {
            eventId: id,
            startsAt: new Date(startsAt as string),
            endsAt: new Date(endsAt as string),
          },
        });
      }

      if (dto.ticketTypes) {
        await this.replaceTicketTypes(tx, id, existing.ticketTypes, dto.ticketTypes);
      }

      await tx.auditLog.create({
        data: {
          actorId,
          action: 'EVENT_UPDATE',
          entityType: 'Event',
          entityId: id,
          metadata: { fields: Object.keys(dto) },
        },
      });

      return event;
    });

    return this.detail(updated.id);
  }

  async publish(id: string, actorId: string, organizerId?: string): Promise<{ event: EventDetail }> {
    const event = await this.requireEvent(id, { schedules: true, ticketTypes: true }, organizerId);
    if (event.status === 'CANCELLED') {
      throw new ConflictException('Cancelled events cannot be published');
    }
    if (event.status !== 'PUBLISHED') {
      this.assertPublishable(event);
      await this.prisma.event.update({ where: { id }, data: { status: 'PUBLISHED' } });
      await this.audit(actorId, 'EVENT_PUBLISH', id, { title: event.title });
    }
    return this.detail(id);
  }

  async unpublish(id: string, actorId: string, organizerId?: string): Promise<{ event: EventDetail }> {
    const event = await this.requireEvent(id, undefined, organizerId);
    if (event.status === 'PUBLISHED') {
      await this.prisma.event.update({ where: { id }, data: { status: 'DRAFT' } });
      await this.audit(actorId, 'EVENT_UNPUBLISH', id, { title: event.title });
    }
    return this.detail(id);
  }

  async cancel(id: string, actorId: string, organizerId?: string): Promise<{ event: EventDetail }> {
    const event = await this.requireEvent(id, undefined, organizerId);
    if (event.status !== 'CANCELLED') {
      await this.prisma.event.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit(actorId, 'EVENT_CANCEL', id, { title: event.title });
    }
    return this.detail(id);
  }

  async remove(id: string, actorId: string, organizerId?: string): Promise<{ id: string; deleted: boolean }> {
    const event = await this.requireEvent(
      id,
      { _count: { select: { bookings: true, tickets: true } } },
      organizerId,
    );
    if (event.status !== 'DRAFT') {
      throw new ConflictException('Only draft events can be deleted');
    }
    if (event._count.bookings > 0 || event._count.tickets > 0) {
      throw new ConflictException('Event has bookings or tickets and cannot be deleted');
    }
    await this.prisma.$transaction([
      this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'EVENT_DELETE',
          entityType: 'Event',
          entityId: id,
          metadata: { title: event.title },
        },
      }),
      this.prisma.event.delete({ where: { id } }),
    ]);
    return { id, deleted: true };
  }

  // ─────────────────────────────── Poster ────────────────────────────────

  async setPoster(
    id: string,
    file: { buffer: Buffer; mimetype: string },
    organizerId?: string,
  ): Promise<{ posterUrl: string }> {
    const event = await this.requireEvent(id, undefined, organizerId);
    const stored = await this.storage.save(file);
    if (event.posterUrl) {
      await this.storage.removeByUrl(event.posterUrl).catch(() => undefined);
    }
    await this.prisma.event.update({ where: { id }, data: { posterUrl: stored.url } });
    return { posterUrl: stored.url };
  }

  async removePoster(id: string, actorId: string, organizerId?: string): Promise<{ posterUrl: null }> {
    const event = await this.requireEvent(id, undefined, organizerId);
    if (event.posterUrl) {
      await this.storage.removeByUrl(event.posterUrl).catch(() => undefined);
      await this.prisma.event.update({ where: { id }, data: { posterUrl: null } });
      await this.audit(actorId, 'POSTER_REMOVE', id, {});
    }
    return { posterUrl: null };
  }

  // ────────────────────────────── Helpers ────────────────────────────────

  private async requireEvent<T extends Prisma.EventInclude>(
    id: string,
    include?: T,
    organizerId?: string,
  ): Promise<Prisma.EventGetPayload<{ include: T }>> {
    const event = await this.prisma.event.findUnique({
      where: { id },
      ...(include ? { include } : {}),
    });
    if (!event) throw new NotFoundException('Event not found');
    if (organizerId && event.organizerId !== organizerId) throw new NotFoundException('Event not found');
    return event as Prisma.EventGetPayload<{ include: T }>;
  }

  private assertPublishable(event: {
    maxCapacity: number;
    schedules: unknown[];
    ticketTypes: unknown[];
  }): void {
    if (!event.schedules.length) {
      throw new BadRequestException('Event needs a start and end date before it can be published');
    }
    if (!event.ticketTypes.length) {
      throw new BadRequestException('Event needs at least one ticket type before it can be published');
    }
    if (event.maxCapacity < 1) {
      throw new BadRequestException('Event capacity must be at least 1 before it can be published');
    }
  }

  private validateEventDates(input: {
    startsAt?: string;
    endsAt?: string;
    registrationOpensAt?: string;
    registrationDeadline?: string;
  }): void {
    const start = input.startsAt ? new Date(input.startsAt) : null;
    const end = input.endsAt ? new Date(input.endsAt) : null;
    if (start && end && end.getTime() <= start.getTime()) {
      throw new BadRequestException('End date/time must be after start date/time');
    }
    const opens = input.registrationOpensAt ? new Date(input.registrationOpensAt) : null;
    const deadline = input.registrationDeadline ? new Date(input.registrationDeadline) : null;
    if (opens && deadline && deadline.getTime() <= opens.getTime()) {
      throw new BadRequestException('Registration closing date must be after the opening date');
    }
    if (deadline && start && deadline.getTime() > start.getTime()) {
      throw new BadRequestException('Registration must close before the event starts');
    }
    if (opens && start && opens.getTime() >= start.getTime()) {
      throw new BadRequestException('Registration must open before the event starts');
    }
  }

  private validateTicketInputs(
    tickets: TicketTypeInputDto[],
    existing?: Array<{ id: string; name: string; soldCount: number; capacity: number }>,
  ): void {
    const seen = new Set<string>();
    for (const ticket of tickets) {
      const key = ticket.name.trim().toLowerCase();
      if (seen.has(key)) {
        throw new BadRequestException(`Duplicate ticket type name: "${ticket.name.trim()}"`);
      }
      seen.add(key);
      if (ticket.salesStartsAt && ticket.salesEndsAt) {
        if (new Date(ticket.salesEndsAt).getTime() <= new Date(ticket.salesStartsAt).getTime()) {
          throw new BadRequestException(
            `Ticket "${ticket.name.trim()}": sales end date must be after the sales start date`,
          );
        }
      }
      const match = existing?.find((row) => row.name.toLowerCase() === key);
      if (match && ticket.quantity < match.soldCount) {
        throw new BadRequestException(
          `Ticket "${ticket.name.trim()}" cannot be reduced below ${match.soldCount} already sold`,
        );
      }
    }
    if (existing) {
      for (const row of existing) {
        const stillPresent = seen.has(row.name.toLowerCase());
        if (!stillPresent && row.soldCount > 0) {
          throw new ConflictException(
            `Ticket type "${row.name}" has sold tickets and cannot be removed`,
          );
        }
      }
    }
  }

  private ticketTypeCreateInput(eventId: string, ticket: TicketTypeInputDto) {
    return {
      eventId,
      name: ticket.name.trim(),
      description: ticket.description?.trim() || null,
      price: ticket.price,
      capacity: ticket.quantity,
      salesStartsAt: ticket.salesStartsAt ? new Date(ticket.salesStartsAt) : null,
      salesEndsAt: ticket.salesEndsAt ? new Date(ticket.salesEndsAt) : null,
    };
  }

  private async replaceTicketTypes(
    tx: Prisma.TransactionClient,
    eventId: string,
    existing: Array<{ id: string; name: string; soldCount: number }>,
    tickets: TicketTypeInputDto[],
  ): Promise<void> {
    const keep = new Set<string>();
    for (const ticket of tickets) {
      const key = ticket.name.trim().toLowerCase();
      keep.add(key);
      const match = existing.find((row) => row.name.toLowerCase() === key);
      if (match) {
        await tx.ticketType.update({
          where: { id: match.id },
          data: {
            description: ticket.description?.trim() || null,
            price: ticket.price,
            capacity: ticket.quantity,
            salesStartsAt: ticket.salesStartsAt ? new Date(ticket.salesStartsAt) : null,
            salesEndsAt: ticket.salesEndsAt ? new Date(ticket.salesEndsAt) : null,
          },
        });
      } else {
        await tx.ticketType.create({ data: this.ticketTypeCreateInput(eventId, ticket) });
      }
    }
    const removable = existing.filter((row) => !keep.has(row.name.toLowerCase()));
    if (removable.length) {
      await tx.ticketType.deleteMany({ where: { id: { in: removable.map((row) => row.id) } } });
    }
  }

  private async uniqueSlug(title: string): Promise<string> {
    const base = slugify(title);
    let candidate = base;
    for (let suffix = 2; suffix < 100; suffix += 1) {
      const clash = await this.prisma.event.findUnique({ where: { slug: candidate } });
      if (!clash) return candidate;
      candidate = `${base}-${suffix}`;
    }
    return `${base}-${Date.now().toString(36)}`;
  }

  private async audit(
    actorId: string,
    action: string,
    entityId: string,
    metadata: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: { actorId, action, entityType: 'Event', entityId, metadata },
    });
  }
}
