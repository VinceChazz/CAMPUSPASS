import { Module } from '@nestjs/common';
import { MembershipVerificationService } from './membership-verification.service';
import { OcrService } from './ocr.service';
import { SyntheticInstitutionProvider } from './providers';
import { VerificationHealthController } from './verification-health.controller';
@Module({ controllers: [VerificationHealthController], providers: [MembershipVerificationService, OcrService, SyntheticInstitutionProvider], exports: [MembershipVerificationService] })
export class VerificationModule {}
