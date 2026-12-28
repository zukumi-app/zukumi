import { isAssignable, type DocumentView, type Id } from '@zukumi/model';
import type { PersonRef } from '@zukumi/model/service';

/**
 * Whether people can be put in charge on a board. While it is off, those who are stay and can only be
 * taken off. While nobody may be named, nothing of it exists.
 */
export type AssigningState = 'on' | 'off' | 'unnamed';

export interface PeopleToChoose {
  /** Everybody who is here, the own person first. */
  readonly here: readonly PersonRef[];
  /** Everybody else with access to the board, and whoever is in charge without having it any more. */
  readonly away: readonly PersonRef[];
}

/** How many objects each person takes care of. */
export function assignedCounts(view: DocumentView): ReadonlyMap<Id, number> {
  const counts = new Map<Id, number>();
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object === undefined || !isAssignable(object)) continue;
    const { assignee } = object.props;
    if (assignee !== null) counts.set(assignee, (counts.get(assignee) ?? 0) + 1);
  }
  return counts;
}
