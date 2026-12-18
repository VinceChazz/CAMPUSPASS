import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuthModule } from '../auth/auth.module';
import { OrganizerEventsController } from './organizer-events.controller';

@Module({
  imports: [AuthModule, AdminModule],
  controllers: [OrganizerEventsController],
})
export class OrganizerModule {}
