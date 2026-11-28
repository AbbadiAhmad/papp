import { IsIn, IsOptional, IsString } from 'class-validator';

const FILTERS = ['open', 'all', 'waiting', 'ready', 'fulfilled', 'cancelled', 'expired'] as const;

/** `GET reservations` (staff): `open` = waiting + ready (default). */
export class ListReservationsDto {
  @IsOptional()
  @IsIn(FILTERS)
  status?: (typeof FILTERS)[number];

  /** Book title/author, or the reader's name or code. */
  @IsOptional()
  @IsString()
  search?: string;
}
