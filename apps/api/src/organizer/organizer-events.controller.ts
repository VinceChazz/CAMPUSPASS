import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AdminEventsService } from '../admin/admin-events.service';
import { CreateEventDto } from '../admin/dto/create-event.dto';
import { UpdateEventDto } from '../admin/dto/update-event.dto';
import { ListAdminEventsQueryDto } from '../admin/dto/list-admin-events.query.dto';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { PosterUploadOptions } from '../storage/storage.options';

@Controller('organizer/events')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ORGANIZER')
export class OrganizerEventsController {
  constructor(private readonly events: AdminEventsService) {}

  @Get()
  list(
    @Query() query: ListAdminEventsQueryDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.list(query, user.sub);
  }

  @Get(':id')
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.detail(id, user.sub);
  }

  @Post()
  create(
    @Body() dto: CreateEventDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.create(dto, user.sub, user.sub);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.update(id, dto, user.sub, user.sub);
  }

  @Patch(':id/publish')
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.publish(id, user.sub, user.sub);
  }

  @Patch(':id/unpublish')
  unpublish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.unpublish(id, user.sub, user.sub);
  }

  @Patch(':id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.cancel(id, user.sub, user.sub);
  }

  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.remove(id, user.sub, user.sub);
  }

  @Post(':id/poster')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: PosterUploadOptions.limits(),
      fileFilter: PosterUploadOptions.fileFilter(),
    }),
  )
  uploadPoster(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: { sub: string },
  ) {
    if (!file) throw new BadRequestException('A poster image file is required (PNG, JPEG or WebP)');
    return this.events.setPoster(id, file, user.sub);
  }

  @Delete(':id/poster')
  removePoster(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { sub: string },
  ) {
    return this.events.removePoster(id, user.sub, user.sub);
  }
}
