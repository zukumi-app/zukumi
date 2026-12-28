import type { WorkshopState } from '@zukumi/model/service';

/** Whether something is planned or somebody is in charge right now. */
export function isWorkshop({ agenda, moderator, timer }: WorkshopState): boolean {
  return agenda.steps.length > 0 || moderator !== null || timer !== null;
}
