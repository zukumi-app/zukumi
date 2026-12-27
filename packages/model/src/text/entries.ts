import { applyEntryTo } from '../apply.ts';
import { type Id } from '../base.ts';
import { ObjectDraft } from '../object-map.ts';
import { type BoardObject, type BoardState } from '../objects.ts';
import { type Entry } from '../operations.ts';
import { compactText } from './document.ts';

/**
 * Applies saved entries in their order. Text updates of entries still contain deleted characters, so
 * every changed field is folded before anybody gets to see it.
 */
export function followEntries(state: BoardState, entries: readonly Entry[]): BoardState {
  const objects = new ObjectDraft(state.objects);
  let { seq } = state;
  for (const entry of entries) {
    if (entry.seq !== seq + 1) throw new Error('The entries do not follow the state');
    applyEntryTo(objects, entry);
    ({ seq } = entry);
  }
  for (const id of idsWithNewText(entries)) {
    const object = objects.get(id);
    if (object !== undefined) objects.set(id, withCompactTexts(object));
  }
  return { epoch: state.epoch, seq, objects: objects.finish() };
}

function idsWithNewText(entries: readonly Entry[]): Set<Id> {
  const operations = entries.flatMap((entry) => entry.operations);
  return new Set(operations.flatMap((each) => (each.op === 'text' ? [each.object] : [])));
}

function withCompactTexts(object: BoardObject): BoardObject {
  const texts = Object.entries(object.texts).map(([name, field]) => [name, compactText(field)]);
  return { ...object, texts: Object.fromEntries(texts) as BoardObject['texts'] };
}
