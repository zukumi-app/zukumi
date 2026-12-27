import * as Y from 'yjs';
import { type TextField } from '../rich-text.ts';
import { openTextDoc, textFragment } from '../text/index.ts';

/** Yjs adds every item it compares with to two sets while it looks for the place of a new one. */
export function comparisonsDuring(act: () => void): number {
  return observed(act).comparisons;
}

export function observed<T>(act: () => T): { comparisons: number; outcome: T } {
  const add = Object.getOwnPropertyDescriptor(Set.prototype, 'add');
  if (add === undefined) throw new Error('unreachable');
  let count = 0;
  const original = add.value as (this: Set<unknown>, value: unknown) => Set<unknown>;
  Object.defineProperty(Set.prototype, 'add', {
    ...add,
    value(this: Set<unknown>, value: unknown) {
      count += 1;
      return original.call(this, value);
    },
  });
  try {
    const outcome = act();
    return { comparisons: count / 2, outcome };
  } finally {
    Object.defineProperty(Set.prototype, 'add', add);
  }
}

/** Yjs asks every item it walks past whether it is deleted. */
export function itemsPassedDuring(act: () => void): number {
  const deleted = Object.getOwnPropertyDescriptor(Y.Item.prototype, 'deleted');
  if (deleted === undefined) throw new Error('unreachable');
  const { get: read } = deleted as { get: (this: Y.Item) => boolean };
  let count = 0;
  Object.defineProperty(Y.Item.prototype, 'deleted', {
    ...deleted,
    get(this: Y.Item) {
      count += 1;
      return read.call(this);
    },
  });
  try {
    act();
    return count;
  } finally {
    Object.defineProperty(Y.Item.prototype, 'deleted', deleted);
  }
}

interface Neighbours {
  /** Character of the original text. */
  at: (index: number) => Y.ID;
  /** Item of the same update. */
  own: (index: number) => Y.ID;
}
export type Place = (
  neighbours: Neighbours,
  index: number,
  shift: number,
) => Pick<Y.Item, 'origin' | 'rightOrigin'>;

export function firstCharacter(field: TextField): Y.ID {
  const text = (textFragment(openTextDoc(field)).get(0) as Y.XmlElement).get(0) as Y.XmlText;
  if (text._start === null) throw new Error('The text is empty');
  return text._start.id;
}

interface Attack {
  /** First character of the original text. */
  start: Y.ID;
  session: number;
  place: Place;
  shift?: number;
}

/** Characters that claim to stand next to places the editor would never have chosen. */
export function crafted(
  field: TextField,
  count: number,
  { start, session, place, shift = 0 }: Attack,
): string {
  const doc = openTextDoc(field);
  doc.clientID = session;
  const text = (textFragment(doc).get(0) as Y.XmlElement).get(0) as Y.XmlText;
  const before = Y.encodeStateVector(doc);
  const at = (index: number): Y.ID => Y.createID(start.client, start.clock + index);
  const own = (index: number): Y.ID => Y.createID(session, index);
  doc.transact(() => {
    for (let index = 0; index < count; index += 1) text.insert(0, 'y');
  });
  for (const [index, item] of (doc.store.clients.get(session) ?? []).entries()) {
    if (item instanceof Y.Item) Object.assign(item, place({ at, own }, index, shift));
  }
  return Y.encodeStateAsUpdate(doc, before).toBase64();
}
