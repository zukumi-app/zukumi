import {
  foldText,
  uniqueLabels,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';
import { compareNames } from '@zukumi/model/service';
import type { Note } from './column-plan';

export const mostLabels = 10;

export type Labelled = Note | ObjectOf<'card'>;

export function isLabelled(object: BoardObject): object is Labelled {
  return object.kind === 'note' || object.kind === 'card';
}

/** Labels all of these objects have. */
export function sharedLabels(objects: readonly Labelled[]): string[] {
  const [first, ...others] = objects.map((object) => entriesOf(object).map(({ label }) => label));
  if (first === undefined) return [];
  return uniqueLabels(first).filter((label) => others.every((each) => hasLabel(each, label)));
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

/** Suggestions for what has been typed, without those the objects already have. */
export function suggestedLabels(
  known: readonly string[],
  present: readonly string[],
  typed: string,
): string[] {
  const { folded } = foldText(typed.trim());
  return known.filter(
    (label) => !hasLabel(present, label) && foldText(label).folded.includes(folded),
  );
}

/** Adds a label where it is missing. An existing way of writing it wins over the typed one. */
export function addLabel(
  objects: readonly Labelled[],
  typed: string,
  known: readonly string[],
  newId: () => Id,
): Operation[] {
  const written = writtenOf(typed);
  const label = known.find((each) => isSame(each, written)) ?? written;
  if (label === '') return [];
  return objects
    .filter((object) => {
      const present = entriesOf(object);
      return present.length < mostLabels && !present.some((each) => isSame(each.label, label));
    })
    .map(({ id }) => ({ op: 'set', object: id, props: { [`labels/${newId()}`]: label } }));
}

export function removeLabel(objects: readonly Labelled[], label: string): Operation[] {
  return objects.flatMap((object): Operation[] => {
    const names = entriesOf(object).filter((each) => isSame(each.label, label));
    if (names.length === 0) return [];
    const props = Object.fromEntries(names.map(({ name }) => [name, null]));
    return [{ op: 'set', object: object.id, props }];
  });
}

function entriesOf({ props }: BoardObject): { name: string; label: string }[] {
  return Object.entries<unknown>({ ...props }).flatMap(([name, label]) =>
    name.startsWith('labels/') && typeof label === 'string' ? [{ name, label }] : [],
  );
}

/** Whether a typed label is among these, however it is written. */
export function hasLabel(labels: readonly string[], typed: string): boolean {
  return labels.some((each) => isSame(each, writtenOf(typed)));
}

function writtenOf(typed: string): string {
  return typed.replaceAll(/\s+/g, ' ').trim();
}

function isSame(a: string, b: string): boolean {
  return foldText(a).folded === foldText(b).folded;
}
