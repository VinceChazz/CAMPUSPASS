import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { MembershipEvidenceType } from '@prisma/client';
const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export class SubmitMembershipApplicationDto {
  @IsUUID() institutionId!: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(100) studentId!: string;
  @IsEnum(MembershipEvidenceType) evidenceType!: MembershipEvidenceType;
}
