import { Type } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** Profile-only update. Never accepts roles, email or password changes. */
export class UpdateStudentDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^[0-9+()\- ]*$/, {
    message: 'phone may only contain digits, spaces and + ( ) -',
  })
  phone?: string;
}
