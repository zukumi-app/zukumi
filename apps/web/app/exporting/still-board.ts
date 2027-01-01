import { remainingObjects, type BoardObject, type DocumentView } from '@zukumi/model';

/** A board as it was, whatever happens on the real one. */
export interface StillBoard {
  readonly view: DocumentView;
  /** Whether people may be named in it. */
  readonly isNamed: boolean;
}

export function stillOf(objects: readonly BoardObject[], isNamed: boolean): StillBoard {
  const known = new Map(objects.map((object) => [object.id, object]));
  return {
    isNamed,
    view: { size: known.size, get: (id) => known.get(id), ids: () => known.keys() },
  };
}

export function stillNow(view: DocumentView, isNamed: boolean): StillBoard {
  const objects = [...view.ids()].flatMap((id) => view.get(id) ?? []);
  return stillOf(objects, isNamed);
}

/** Without whatever may no longer be seen. */
export function remainingOf(still: StillBoard, now: DocumentView, isNamed: boolean): StillBoard {
  return stillOf(remainingObjects(still.view, now), isNamed);
}

/** Whether something in it is gone, also something that an object in it only names. */
export function hasLost({ view }: StillBoard, now: DocumentView): boolean {
  const remaining = remainingObjects(view, now);
  if (remaining.length !== view.size) return true;
  return remaining.some((object) => {
    const before = view.get(object.id);
    return before !== object && JSON.stringify(before?.props) !== JSON.stringify(object.props);
  });
}

/** Whether it shows anything that may no longer be seen. */
export function isOutdated(still: StillBoard, now: DocumentView, mayName: boolean): boolean {
  return (still.isNamed && !mayName) || hasLost(still, now);
}
