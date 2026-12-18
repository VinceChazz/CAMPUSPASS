import { Module } from '@nestjs/common';
import { AdminEventsController } from './admin-events.controller';
import { AdminEventsService } from './admin-events.service';
import { AdminAccountsController } from './admin-accounts.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [AdminEventsController, AdminAccountsController],
  providers: [AdminEventsService],
  exports: [AdminEventsService],
})
export class AdminModule {}
