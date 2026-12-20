import { Controller, Get } from '@nestjs/common';
import { MembershipVerificationService } from './membership-verification.service';
@Controller('health')
export class VerificationHealthController {
  constructor(private readonly verification: MembershipVerificationService) {}
  @Get('verification') status() { return this.verification.operationalHealth(); }
}
