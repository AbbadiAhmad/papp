import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsUUID, Min } from 'class-validator';

/** Adds a catalog book to a group's plan or to one reader's plan. `position` is 1-based; left out = at the end. */
export class AddPlanBookDto {
  @IsUUID()
  bookId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  position?: number;
}
