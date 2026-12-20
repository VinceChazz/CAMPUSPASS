import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { MembershipVerificationService } from '../verification/membership-verification.service';
import { MembershipApplicationDecisionDto } from './dto/membership-application-decision.dto';

@Controller('admin/membership-applications')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class MembershipApplicationsController {
  constructor(private readonly verification: MembershipVerificationService) {}
  @Get() list(@CurrentUser() actor: { sub: string }, @Query('status') status?: string) { return this.verification.listReviewQueue(actor.sub, status); }
  @Get(':id') detail(@CurrentUser() actor: { sub: string }, @Param('id', ParseUUIDPipe) id: string) { return this.verification.reviewDetail(actor.sub, id); }
  @Get(':id/evidence/:evidenceId')
  @Header('Cache-Control', 'no-store')
  async evidence(@CurrentUser() actor: { sub: string }, @Param('id', ParseUUIDPipe) id: string, @Param('evidenceId', ParseUUIDPipe) evidenceId: string, @Res() response: Response) {
    const detail = await this.verification.reviewDetail(actor.sub, id);
    if (!detail.application.evidence.some((e: { id: string }) => e.id === evidenceId)) return response.status(404).end();
    const file = await this.verification.getAdminEvidence(actor.sub, evidenceId);
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Disposition', 'attachment; filename="membership-evidence"');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(file.bytes);
  }
  @Post(':id/decision') decide(@CurrentUser() actor: { sub: string }, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MembershipApplicationDecisionDto) {
    return this.verification.decide(actor.sub, id, dto.decision, dto.reasonCode);
  }
  @Post(':id/recover-jobs') recover(@CurrentUser() actor: { sub: string }, @Param('id', ParseUUIDPipe) id: string) { return this.verification.recoverJobs(actor.sub, id); }
}
