import { Controller, Get, Param, Query } from '@nestjs/common';
import { EventsService } from './events.service';
import { ListEventsQueryDto } from './dto/list-events.query.dto';

@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@Query() query: ListEventsQueryDto) {
    return this.events.list(query);
  }

  @Get('featured')
  featured() {
    return this.events.featured();
  }

  @Get('categories')
  categories() {
    return this.events.categories();
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.events.detail(id);
  }
}
