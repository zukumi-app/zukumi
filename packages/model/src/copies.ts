import type { Id } from './base.ts';
import type { Lookup, MeasuredHeight } from './geometry/object-geometry.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { detachedReferences } from './references.ts';
import type { TextField } from './rich-text.ts';

/**
 * Copies that stand on their own, for the clipboard or a preview. References to other objects are
 * detached. Neither people nor editing state go along.
 */
export function standaloneCopies(
  objects: readonly BoardObject[],
  get: Lookup,
  height?: MeasuredHeight,
): BoardObject[] {
  // A figure stands for one person, who is on the board only once.
  const copied = objects.filter(({ kind }) => kind !== 'person_figure');
  const ids = new Set<Id>(copied.map(({ id }) => id));
  return copied.map((object) => {
    const props = detachedReferences(object, (id) => ids.has(id), get, height);
    return simplified(props === null ? object : withProps(object, props));
  });
}

function simplified(object: BoardObject): BoardObject {
  const kept = withoutRetained(unveiled(withoutPeople(withoutEditingState(object))));
  return { ...kept, changedSeqs: {} };
}

/** A copy without what the object has been before. */
export function withoutRetained(object: BoardObject): BoardObject {
  const copy = { ...object };
  delete copy.retained;
  return copy;
}

/** Neither who has written the object nor who has to do with it. */
export function withoutPeople(object: BoardObject): BoardObject {
  return withProps(object, {
    ...('author' in object.props && { author: null }),
    ...('assignee' in object.props && { assignee: null }),
    ...('pad' in object.props && { pad: null }),
  });
}

/** The contents of a hidden frame stay with the original, so nobody could ever show them here. */
export function unveiled(object: BoardObject): BoardObject {
  return object.kind === 'frame' ? withProps(object, { isVeiled: false }) : object;
}

/** Enough to show the object, not to write in it. */
export function withoutEditingState(object: BoardObject): BoardObject {
  const texts = Object.entries(object.texts).map(
    ([name, field]) => [name, withoutState(field)] as const,
  );
  return { ...object, texts: Object.fromEntries(texts) };
}

function withoutState({ generation, content }: TextField): TextField {
  return { generation, content, state: '' };
}
