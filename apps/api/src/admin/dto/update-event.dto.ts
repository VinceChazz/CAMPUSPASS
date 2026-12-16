import { PartialType } from '@nestjs/mapped-types';
import { CreateEventDto } from './create-event.dto';

/**
 * Partial update of an event. When `ticketTypes` is supplied it replaces the
 * ticket lineup (existing rows are matched by name so sold inventory is kept).
 */
export class UpdateEventDto extends PartialType(CreateEventDto) {}
