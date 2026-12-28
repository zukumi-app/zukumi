import type { DocumentView, Id, Operation, Point } from '@zukumi/model';
import { kinds, orderBetween, without } from '@zukumi/model';

/** An empty note with the usual look on top of everything else. */
export function newNote(object: Id, { x, y }: Point, view: DocumentView): Operation {
  const defaults = without(kinds.note.defaults(), 'author');
  const props = { ...defaults, x, y, order: orderBetween(highestOrder(view), null) };
  return { op: 'create', object, kind: 'note', props };
}

/** Key of the topmost object, `null` on an empty board. */
export function highestOrder(view: DocumentView): string | null {
  let highest: string | null = null;
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object === undefined) continue;
    const { order } = object.props;
    if (highest === null || order > highest) highest = order;
  }
  return highest;
}
