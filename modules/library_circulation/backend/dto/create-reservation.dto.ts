import { IsUUID } from 'class-validator';

/** A reader reserves a book for themselves. */
export class CreateReservationDto {
  @IsUUID()
  bookId!: string;
}

/** Staff reserve a book on a reader's behalf. */
export class CreateReservationForReaderDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  bookId!: string;
}
