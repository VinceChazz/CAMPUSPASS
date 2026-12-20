import { Module } from '@nestjs/common';
import { AdminEventsController } from './admin-events.controller';
import { AdminEventsService } from './admin-events.service';
import { AdminAccountsController } from './admin-accounts.controller';
import { InstitutionsController } from './institutions.controller';
import { MembershipsController } from './memberships.controller';
import { InstitutionAdminService } from './institution-admin.service';
import { MembershipEligibilityService } from './membership-eligibility.service';
import { AuthModule } from '../auth/auth.module';
import { MembershipApplicationsController } from './membership-applications.controller';
import { VerificationModule } from '../verification/verification.module';

@Module({
  imports: [AuthModule, VerificationModule],
  controllers: [
    AdminEventsController,
    AdminAccountsController,
    InstitutionsController,
    MembershipsController,
    MembershipApplicationsController,
  ],
  providers: [AdminEventsService, InstitutionAdminService, MembershipEligibilityService],
  exports: [AdminEventsService, InstitutionAdminService, MembershipEligibilityService],
})
export class AdminModule {}
