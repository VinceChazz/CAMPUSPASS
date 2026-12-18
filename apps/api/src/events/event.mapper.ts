import type { Prisma } from '@prisma/client';

/** Turn a title into a URL-safe slug base. */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'event';
}

/** Escape LIKE/ILIKE wildcards in user-supplied search text. */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export type EventListRow = Prisma.EventGetPayload<{
  include: {
    category: true;
    venue: true;
    schedules: { orderBy: { startsAt: 'asc' }; take: 1 };
    ticketTypes: { orderBy: { price: 'asc' } };
  };
}>;

export type EventDetailRow = Prisma.EventGetPayload<{
  include: {
    category: true;
    venue: true;
    schedules: { orderBy: { startsAt: 'asc' } };
    ticketTypes: { orderBy: { price: 'asc' } };
  };
}>;

export interface TicketTypeInfo {
  id: string;
  name: string;
  description: string | null;
  price: number;
  capacity: number;
  soldCount: number;
  remaining: number;
  salesStartsAt: string | null;
  salesEndsAt: string | null;
}

export interface EventListItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  access: string;
  posterUrl: string | null;
  status: string;
  featured: boolean;
  category: { id: string; name: string };
  venue: { id: string; name: string; address: string | null };
  maxCapacity: number;
  startsAt: string | null;
  endsAt: string | null;
  registrationOpensAt: string | null;
  registrationDeadline: string | null;
  ticketTypeCount: number;
  priceFrom: number | null;
  isFree: boolean;
  ticketsRemaining: number;
  soldOut: boolean;
}

export interface TicketTypeDetail extends TicketTypeInfo {
  salesOpen: boolean;
}

export interface EventDetail extends EventListItem {
  description: string;
  cancellationPolicy: string | null;
  rules: string | null;
  schedules: Array<{ startsAt: string; endsAt: string }>;
  ticketTypes: TicketTypeDetail[];
  totalTicketsRemaining: number;
  createdAt: string;
  updatedAt: string;
}

const EXCERPT_LENGTH = 280;

function excerpt(description: string): string {
  if (description.length <= EXCERPT_LENGTH) return description;
  return `${description.slice(0, EXCERPT_LENGTH).trimEnd()}…`;
}

function mapTicketType(
  ticket: EventDetailRow['ticketTypes'][number],
  now = new Date(),
): TicketTypeDetail {
  const remaining = Math.max(ticket.capacity - ticket.soldCount, 0);
  const salesOpen =
    (!ticket.salesStartsAt || ticket.salesStartsAt <= now) &&
    (!ticket.salesEndsAt || ticket.salesEndsAt >= now);
  return {
    id: ticket.id,
    name: ticket.name,
    description: ticket.description,
    price: Number(ticket.price),
    capacity: ticket.capacity,
    soldCount: ticket.soldCount,
    remaining,
    salesStartsAt: ticket.salesStartsAt?.toISOString() ?? null,
    salesEndsAt: ticket.salesEndsAt?.toISOString() ?? null,
    salesOpen,
  };
}

export function mapEventListItem(event: EventListRow): EventListItem {
  const schedule = event.schedules[0] ?? null;
  const ticketTypes = event.ticketTypes.map((t) => mapTicketType(t));
  const prices = ticketTypes.map((t) => t.price);
  const ticketsRemaining = ticketTypes.reduce((sum, t) => sum + t.remaining, 0);
  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    excerpt: excerpt(event.description),
    access: event.access,
    posterUrl: event.posterUrl,
    status: event.status,
    featured: event.featured,
    category: { id: event.category.id, name: event.category.name },
    venue: { id: event.venue.id, name: event.venue.name, address: event.venue.address },
    maxCapacity: event.maxCapacity,
    startsAt: schedule?.startsAt.toISOString() ?? null,
    endsAt: schedule?.endsAt.toISOString() ?? null,
    registrationOpensAt: event.registrationOpensAt?.toISOString() ?? null,
    registrationDeadline: event.registrationDeadline?.toISOString() ?? null,
    ticketTypeCount: ticketTypes.length,
    priceFrom: prices.length ? Math.min(...prices) : null,
    isFree: prices.length > 0 && prices.every((p) => p === 0),
    ticketsRemaining,
    soldOut: ticketsRemaining <= 0,
  };
}

export function mapEventDetail(event: EventDetailRow): EventDetail {
  const base = mapEventListItem(event as unknown as EventListRow);
  const ticketTypes = event.ticketTypes.map((t) => mapTicketType(t));
  return {
    ...base,
    description: event.description,
    cancellationPolicy: event.cancellationPolicy,
    rules: event.rules,
    schedules: event.schedules.map((s) => ({
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
    })),
    ticketTypes,
    totalTicketsRemaining: ticketTypes.reduce((sum, t) => sum + t.remaining, 0),
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}
