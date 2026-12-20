import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
export class MembershipApplicationDecisionDto {
  @IsIn(['APPROVE','REJECT','RESUBMIT']) decision!: 'APPROVE'|'REJECT'|'RESUBMIT';
  @IsString() @MinLength(3) @MaxLength(80) reasonCode!: string;
}
