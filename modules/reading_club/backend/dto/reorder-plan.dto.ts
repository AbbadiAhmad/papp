import { IsArray, IsUUID } from 'class-validator';

/** The complete plan item ids in the wanted order — it must list every item of the plan exactly once. */
export class ReorderPlanDto {
  @IsArray()
  @IsUUID('all', { each: true })
  itemIds!: string[];
}
