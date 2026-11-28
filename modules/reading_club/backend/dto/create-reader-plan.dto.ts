import { IsOptional, IsUUID } from 'class-validator';

/** Copies the reader's group plan for them. `startItemId` is the group plan item to start at; left out = the first book. */
export class CreateReaderPlanDto {
  @IsOptional()
  @IsUUID()
  startItemId?: string;
}
