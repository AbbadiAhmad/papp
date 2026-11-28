import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

/** `GET /plan/demand` — which books the readers' plans need soon, against the copies the library has. */
export class PlanDemandQueryDto {
  @IsOptional()
  @IsUUID()
  episodeId?: string;

  /** How many of each reader's next unread books count as "needed soon" (1-10, default 3). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10)
  lookahead?: number;
}

/** `GET /plan/books` — the catalog book picker. */
export class PlanBookSearchDto {
  @IsOptional()
  @IsString()
  search?: string;
}
