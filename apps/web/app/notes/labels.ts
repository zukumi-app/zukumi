import {
  foldText,
  uniqueLabels,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
} from '@zukumi/model';
import { compareNames } from '@zukumi/model/service';
import type { Note } from './column-plan';

export const mostLabels = 10;

/** Labels all of these notes have. */
export function sharedLabels(notes: readonly Note[]): string[] {
  const [first, ...others] = notes.map((note) => entriesOf(note).map(({ label }) => label));
  if (first === undefined) return [];
  return uniqueLabels(first).filter((label) => others.every((each) => includes(each, label)));
}

/** Everything the board uses already, the most common first. */
export function labelsOnBoard(view: DocumentView): string[] {
  const counts = new Map<string, number>();
  const spelled: string[] = [];
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object === undefined) continue;
    for (const { label } of entriesOf(object)) {
      const { folded } = foldText(label);
      counts.set(folded, (counts.get(folded) ?? 0) + 1);
      spelled.push(label);
    }
  }
  const countOf = (label: string) => counts.get(foldText(label).folded) ?? 0;
  return uniqueLabels(spelled).toSorted((a, b) => {
    const difference = countOf(b) - countOf(a);
    return difference === 0 ? compareNames(a, b) : difference;
  });
}

/** Suggestions for what has been typed, without those the notes already have. */
export function suggestedLabels(
  known: readonly string[],
  present: readonly string[],
  typed: string,
): string[] {
  const { folded } = foldText(typed.trim());
  return known.filter(
    (label) => !includes(present, label) && foldText(label).folded.includes(folded),
  );
}

/** Adds a label where it is missing. An existing way of writing it wins over the typed one. */
export function addLabel(
  notes: readonly Note[],
  typed: string,
  known: readonly string[],
  newId: () => Id,
): Operation[] {
  const label = known.find((each) => isSame(each, typed.trim())) ?? typed.trim();
  if (label === '') return [];
  return notes
    .filter((note) => {
      const present = entriesOf(note);
      return present.length < mostLabels && !present.some((each) => isSame(each.label, label));
    })
    .map(({ id }) => ({ op: 'set', object: id, props: { [`labels/${newId()}`]: label } }));
}

export function removeLabel(notes: readonly Note[], label: string): Operation[] {
  return notes.flatMap((note): Operation[] => {
    const names = entriesOf(note).filter((each) => isSame(each.label, label));
    if (names.length === 0) return [];
    const props = Object.fromEntries(names.map(({ name }) => [name, null]));
    return [{ op: 'set', object: note.id, props }];
  });
}

function entriesOf({ props }: BoardObject): { name: string; label: string }[] {
  return Object.entries<unknown>({ ...props }).flatMap(([name, label]) =>
    name.startsWith('labels/') && typeof label === 'string' ? [{ name, label }] : [],
  );
}

function includes(labels: readonly string[], label: string): boolean {
  return labels.some((each) => isSame(each, label));
}

function isSame(a: string, b: string): boolean {
  return foldText(a).folded === foldText(b).folded;
}
