import { IsInt, Max, Min } from 'class-validator';

/** Admin-tunable reservation rules (LIBRARY_CIRCULATION-D60) — never hardcoded. */
export class UpdateReservationPolicyDto {
  /** How many days a returned copy is held for the first reader in the queue before it goes to the next one. */
  @IsInt()
  @Min(1)
  @Max(60)
  holdDays!: number;

  /** How many open (waiting or ready) reservations one reader may have at once. */
  @IsInt()
  @Min(1)
  @Max(50)
  maxPerReader!: number;
}
