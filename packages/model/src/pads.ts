import type { Id } from './base.ts';
import type { ObjectOf } from './objects.ts';

/** Whether the person may take notes from the pad. A personal one only gives them to its owner. */
export function mayTakeFrom({ props: { assignee } }: ObjectOf<'pad'>, person: Id): boolean {
  return assignee === null || assignee === person;
}
