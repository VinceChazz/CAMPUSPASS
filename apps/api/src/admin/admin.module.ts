import { Module } from '@nestjs/common';
import { AdminEventsController } from './admin-events.controller';
import { AdminEventsService } from './admin-events.service';
import { AdminAccountsController } from './admin-accounts.controller';
import { InstitutionsController } from './institutions.controller';
import { MembershipsController } from './memberships.controller';
import { InstitutionAdminService } from './institution-admin.service';
import { MembershipEligibilityService } from './membership-eligibility.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [AuthModule],
  controllers: [
    AdminEventsController,
    AdminAccountsController,
    InstitutionsController,
    MembershipsController,
  ],
  providers: [AdminEventsService, InstitutionAdminService, MembershipEligibilityService],
  exports: [AdminEventsService, InstitutionAdminService, MembershipEligibilityService],
})
export class AdminModule {}
