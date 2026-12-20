import { BadRequestException, Body, Controller, Get, Header, Param, ParseUUIDPipe, Patch, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { MAX_EVIDENCE_BYTES } from '../storage/private-evidence.storage';
import { MembershipEvidenceType } from '@prisma/client';
import { SubmitMembershipApplicationDto } from './dto/submit-membership-application.dto';
import { MembershipVerificationService } from '../verification/membership-verification.service';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { StudentsService } from './students.service';
import { UpdateStudentDto } from './dto/update-student.dto';

@Controller('students')
@UseGuards(AuthGuard, RolesGuard)
@Roles('STUDENT')
export class StudentsController {
  constructor(private readonly students: StudentsService, private readonly verification: MembershipVerificationService) {}

  @Get('me')
  me(@CurrentUser() user: { sub: string }) {
    return this.students.me(user.sub);
  }

  @Patch('me')
  update(@CurrentUser() user: { sub: string }, @Body() dto: UpdateStudentDto) {
    return this.students.update(user.sub, dto);
  }

  @Get('institutions')
  institutions() { return this.verification.institutions(); }

  @Get('notifications')
  notifications(@CurrentUser() user: { sub: string }) { return this.verification.studentNotifications(user.sub); }

  @Post('notifications/:id/read')
  markNotificationRead(@CurrentUser() user: { sub: string }, @Param('id', ParseUUIDPipe) id: string) { return this.verification.markNotificationRead(user.sub, id); }

  @Get('membership-applications')
  applications(@CurrentUser() user: { sub: string }) { return this.verification.studentApplications(user.sub); }

  @Post('membership-applications')
  @Throttle({ default: { limit: 5, ttl: 60 * 60 * 1000 } })
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE_BYTES, files: 1, fields: 8 } }))
  submit(@CurrentUser() user: { sub: string }, @Body() dto: SubmitMembershipApplicationDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Evidence file is required');
    return this.verification.submit(user.sub, dto, file);
  }

  @Post('membership-applications/:id/resubmit')
  @Throttle({ default: { limit: 5, ttl: 60 * 60 * 1000 } })
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_EVIDENCE_BYTES, files: 1, fields: 4 } }))
  resubmit(@CurrentUser() user: { sub: string }, @Param('id', ParseUUIDPipe) id: string, @Body('studentId') studentId: string, @Body('evidenceType') evidenceType: MembershipEvidenceType, @UploadedFile() file?: Express.Multer.File) {
    if (typeof studentId !== 'string' || studentId.length > 100 || !Object.values(MembershipEvidenceType).includes(evidenceType)) throw new BadRequestException('Student ID and valid evidence type are required');
    return this.verification.resubmit(user.sub, id, { studentId, evidenceType }, file!);
  }

  @Post('membership-applications/:id/withdraw')
  withdraw(@CurrentUser() user: { sub: string }, @Param('id', ParseUUIDPipe) id: string) { return this.verification.withdraw(user.sub, id); }

  @Get('membership-evidence/:id')
  @Header('Cache-Control', 'no-store')
  async evidence(@CurrentUser() user: { sub: string }, @Param('id', ParseUUIDPipe) id: string, @Res() response: Response) {
    const file = await this.verification.getStudentEvidence(user.sub, id);
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Disposition', 'attachment; filename="campuspass-evidence"');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(file.bytes);
  }
}
