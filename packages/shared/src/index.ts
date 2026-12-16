export type UserRole = 'ATTENDEE' | 'ADMIN' | 'ENTRY_STAFF';
export type TicketStatus = 'CONFIRMED' | 'USED' | 'CANCELLED' | 'REFUNDED' | 'EXPIRED';
export interface ApiError { statusCode: number; message: string | string[]; error: string; }
