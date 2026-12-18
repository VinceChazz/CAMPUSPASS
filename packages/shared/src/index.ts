/** Shared CampusPass contracts consumed by the web app, API and mobile app. */

export type UserRole = 'STUDENT' | 'ADMIN' | 'ORGANIZER' | 'STAFF';

export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED';

export type EventAccess = 'INSTITUTION_ONLY' | 'EXTERNAL_ALLOWED' | 'OPEN_TO_ALL';

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED' | 'REFUNDED';

export type TicketStatus = 'CONFIRMED' | 'USED' | 'CANCELLED' | 'REFUNDED' | 'EXPIRED';

export interface ApiError {
  statusCode: number;
  message: string | string[];
  error: string;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  roles: UserRole[];
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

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
  salesOpen: boolean;
}

export interface EventRef {
  id: string;
  title: string;
  posterUrl: string | null;
}

export interface EventListItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  posterUrl: string | null;
  access: EventAccess;
  status: EventStatus;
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

export interface EventDetail extends EventListItem {
  description: string;
  cancellationPolicy: string | null;
  rules: string | null;
  schedules: Array<{ startsAt: string; endsAt: string }>;
  ticketTypes: TicketTypeInfo[];
  totalTicketsRemaining: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryOption {
  id: string;
  name: string;
  eventCount: number;
}

export interface AdminStats {
  total: number;
  published: number;
  draft: number;
  cancelled: number;
  completed: number;
  totalCapacity: number;
  upcoming: number;
}

export interface BookingSummary {
  id: string;
  reference: string;
  status: BookingStatus;
  subtotal: number;
  fees: number;
  createdAt: string;
  confirmedAt: string | null;
  event: { id: string; title: string; posterUrl: string | null; status: EventStatus; startsAt: string | null };
}

export interface TicketSummary {
  id: string;
  ticketNumber: string;
  status: TicketStatus;
  usedAt: string | null;
  createdAt: string;
  event: EventRef;
  ticketType: { name: string; price: number };
  booking: { reference: string; status: BookingStatus };
}

export interface StudentMe {
  account: { id: string; email: string; roles: UserRole[]; createdAt: string };
  profile: { name: string; phone: string | null };
  bookings: BookingSummary[];
  tickets: TicketSummary[];
}

/** Standard CampusPass event taxonomy. */
export const EVENT_CATEGORIES = [
  'Cultural Festivals',
  'Technical Festivals',
  'Hackathons',
  'Workshops',
  'Seminars',
  'Sports',
  'Guest Lectures',
  'College Celebrations',
] as const;
