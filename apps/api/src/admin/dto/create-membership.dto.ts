import { Transform } from 'class-transformer';
import { MembershipEvidenceType } from '@prisma/client';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateMembershipDto {
  @IsUUID()
  userId!: string;

  @IsUUID()
  institutionId!: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsEnum(MembershipEvidenceType)
  evidenceType?: MembershipEvidenceType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  evidenceReference?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  evidenceNote?: string;
}
