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
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminEventsService } from './admin-events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { ListAdminEventsQueryDto } from './dto/list-admin-events.query.dto';
import { PosterUploadOptions } from '../storage/storage.options';

@Controller('admin/events')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminEventsController {
  constructor(private readonly adminEvents: AdminEventsService) {}

  @Get('stats')
  stats() {
    return this.adminEvents.stats();
  }

  @Get()
  list(@Query() query: ListAdminEventsQueryDto) {
    return this.adminEvents.list(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminEvents.detail(id);
  }

  @Post()
  create(@Body() dto: CreateEventDto, @CurrentUser() user: { sub: string }) {
    return this.adminEvents.create(dto, user.sub);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEventDto,
    @CurrentUser() user: { sub: string },
  ) {
    return this.adminEvents.update(id, dto, user.sub);
  }

  @Patch(':id/publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { sub: string }) {
    return this.adminEvents.publish(id, user.sub);
  }

  @Patch(':id/unpublish')
  unpublish(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { sub: string }) {
    return this.adminEvents.unpublish(id, user.sub);
  }

  @Patch(':id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { sub: string }) {
    return this.adminEvents.cancel(id, user.sub);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { sub: string }) {
    return this.adminEvents.remove(id, user.sub);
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
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('A poster image file is required (PNG, JPEG or WebP)');
    }
    return this.adminEvents.setPoster(id, file);
  }

  @Delete(':id/poster')
  removePoster(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: { sub: string }) {
    return this.adminEvents.removePoster(id, user.sub);
  }
}
