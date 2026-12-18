import { Type } from 'class-transformer';
import { EventAccess } from '@prisma/client';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * One sellable ticket category (General Admission, VIP, Early Bird, …).
 * `quantity` becomes TicketType.capacity; price 0 is a free ticket.
 */
export class TicketTypeInputDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  price!: number;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  quantity!: number;

  @IsOptional()
  @IsDateString()
  salesStartsAt?: string;

  @IsOptional()
  @IsDateString()
  salesEndsAt?: string;
}

export class CreateEventDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description!: string;

  /** Category name from the standard CampusPass taxonomy (created if new). */
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  categoryName!: string;

  /** Venue name; created if it does not exist yet. */
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  venue!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  venueAddress?: string;

  @IsDateString()
  startsAt!: string;

  @IsDateString()
  endsAt!: string;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxCapacity!: number;

  @IsOptional()
  @IsDateString()
  registrationOpensAt?: string;

  @IsOptional()
  @IsDateString()
  registrationDeadline?: string;

  @IsOptional()
  @IsBoolean()
  featured?: boolean;

  @IsOptional()
  @IsEnum(EventAccess)
  access?: EventAccess;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  cancellationPolicy?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  rules?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => TicketTypeInputDto)
  ticketTypes!: TicketTypeInputDto[];
}
