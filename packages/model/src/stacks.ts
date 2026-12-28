import type { Id } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { compareText } from './kinds/definition.ts';
import type { ObjectOf } from './objects.ts';

/** The notes of a stack, the top one first. */
export function notesInStack(id: Id, objects: DocumentView): Id[] {
  const notes = [...objects.ids()].flatMap((each) => {
    const object = objects.get(each);
    return object?.kind === 'note' && object.props.parent === id ? object : [];
  });
  return notes.sort(compareInStack).map((each) => each.id);
}

/** From the top one down. Without a rank a note lies at the bottom. */
export function compareInStack(a: ObjectOf<'note'>, b: ObjectOf<'note'>): number {
  const [first, second] = [a.props.rank, b.props.rank];
  if (first === null || second === null) {
    if (first !== second) return first === null ? 1 : -1;
    return compareText(a.id, b.id);
  }
  const byRank = compareText(first, second);
  return byRank === 0 ? compareText(a.id, b.id) : byRank;
}
