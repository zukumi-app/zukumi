import {
  compareLayer,
  deleteOperations,
  holderAt,
  kinds,
  objectSize,
  orderBetween,
  orderRun,
  type BoardObject,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
  type Point,
} from '@zukumi/model';
import { stackedNotes, type StackedNote } from './stacked-notes';

export type Stack = ObjectOf<'stack'>;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Whether the objects can become one stack. Notes that already lie in one count with it. */
export function canStack(objects: readonly BoardObject[]): boolean {
  return objects.length > 1 && objects.every(({ kind }) => kind === 'note' || kind === 'stack');
}

/**
 * Puts notes on top of each other. The one that lies highest stays on top and gives the stack its
 * place and look. With a stack among the objects everything else goes on top of that one.
 */
export function stackUp(
  objects: readonly BoardObject[],
  view: DocumentView,
  newId: Id,
): { readonly stack: Id; readonly operations: Operation[] } | null {
  if (!canStack(objects)) return null;
  const fromTop = objects.toSorted((a, b) => compareLayer(b, a));
  const [stack, ...emptied] = fromTop.filter((object) => object.kind === 'stack');
  const added = fromTop.flatMap((object) => {
    if (object.kind === 'note') return object;
    return object.id === stack?.id ? [] : stackedNotes(object.id, view);
  });
  const [top] = added;
  if (top === undefined) return null;
  const target = stack?.id ?? newId;
  const highest =
    stack === undefined ? null : (stackedNotes(stack.id, view)[0]?.props.rank ?? null);
  const ranks = orderRun(null, highest, added.length);
  return {
    stack: target,
    operations: [
      ...(stack === undefined ? [creationFrom(top, newId)] : []),
      ...added.map(({ id }, index) => set(id, { parent: target, rank: ranks[index] ?? null })),
      ...removal(emptied, added, view),
    ],
  };
}

function creationFrom({ props }: StackedNote, object: Id): Operation {
  const { x, y, order, parent, format, scale, color } = props;
  const look = { x, y, order, parent, format, scale, color };
  return {
    op: 'create',
    object,
    kind: 'stack',
    props: { ...kinds.stack.defaults(), ...look },
  };
}

/** Shows the next note, or the one before. Nothing is lost, the notes go round. */
export function leafThrough(stack: Id, by: 1 | -1, view: DocumentView): Operation[] {
  const notes = stackedNotes(stack, view);
  const [top, bottom] = [notes[0], notes.at(-1)];
  if (top === undefined || bottom === undefined || top === bottom) return [];
  const [highest, lowest] = [top.props.rank, bottom.props.rank];
  if (highest === null || lowest === null) {
    const ids = notes.map(({ id }) => id);
    return inOrder(by === 1 ? [...ids.slice(1), top.id] : [bottom.id, ...ids.slice(0, -1)]);
  }
  return by === 1
    ? [set(top.id, { rank: orderBetween(lowest, null) })]
    : [set(bottom.id, { rank: orderBetween(null, highest) })];
}

export function fanOut({ id, props }: Stack): Operation {
  return set(id, { fan: props.fan === 'open' ? 'closed' : 'open' });
}

/** Gives all notes of the stack a new place, the first one on top. */
export function inOrder(notes: readonly Id[]): Operation[] {
  const ranks = orderRun(null, null, notes.length);
  return notes.map((id, index) => set(id, { rank: ranks[index] ?? null }));
}

/** Lays the notes side by side on free places. The stack is gone afterwards. */
export function layOut(
  stack: Id,
  view: DocumentView,
  placesFor: (size: Size, count: number) => readonly Point[],
): { readonly notes: Id[]; readonly operations: Operation[] } {
  const notes = stackedNotes(stack, view);
  const sizes = notes.map(sizeOf);
  const cell = {
    width: Math.max(0, ...sizes.map(({ width }) => width)),
    height: Math.max(0, ...sizes.map(({ height }) => height)),
  };
  const places = placesFor(cell, notes.length);
  const moved = new Set([stack, ...notes.map(({ id }) => id)]);
  const moves = notes.map((note, index) => {
    const place = places[index] ?? note.props;
    const [x, y] = [Math.round(place.x), Math.round(place.y)];
    const parent = holderAt({ x, y, ...sizeOf(note) }, moved, view);
    return set(note.id, { x, y, parent, rank: null });
  });
  return {
    notes: notes.map(({ id }) => id),
    operations: [...moves, ...removal([{ id: stack }], notes, view)],
  };
}

/** Deletes stacks after detaching everything but their notes, which go elsewhere. */
function removal(
  stacks: readonly { readonly id: Id }[],
  notes: readonly StackedNote[],
  view: DocumentView,
): Operation[] {
  const moved = new Set(notes.map(({ id }) => id));
  return deleteOperations(new Set(stacks.map(({ id }) => id)), view).filter(
    ({ object }) => !moved.has(object),
  );
}

function sizeOf(note: StackedNote): Size {
  const { width, height } = objectSize(note);
  return { width, height: height === 'content' ? width : height };
}

function set(object: Id, props: Record<string, unknown>): Operation {
  return { op: 'set', object, props };
}
