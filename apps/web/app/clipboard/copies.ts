import {
  createdObject,
  holderFinder,
  layerOrder,
  outerRect,
  type BoardObject,
  type CreateOperation,
  type DocumentView,
  type Id,
  type Operation,
  type OwnText,
  type Point,
} from '@zukumi/model';
import { withProps } from '../rounds/changed-operation';
import { cloneSteps } from '@zukumi/model/text';
import { inTurns } from '@zukumi/engine/turns';
import type { LastCopy } from './repeat-offset';

export { withInCharge } from './kept-assignees';

export interface Copies {
  readonly operations: readonly Operation[];
  readonly texts: readonly OwnText[];
  /** The id of each copy by that of its original. */
  readonly copyOf: ReadonlyMap<Id, Id>;
  /** Copies that no other copy holds. */
  readonly select: readonly Id[];
  /** One of the copies with its original. */
  readonly pair: LastCopy | null;
}

export interface CopyOptions {
  readonly view: DocumentView;
  /** How far the copies lie from the originals. */
  readonly by: Point;
  /** The copies lie above this layer. */
  readonly above: string | null;
  newId: () => Id;
  /** How high an original is shown. Its copy has no text yet, so it cannot be measured itself. */
  heightOf: (original: BoardObject) => number | undefined;
}

/** Copies with their text, connected among themselves, and held by the frame they come to lie in. */
export function copiesOf(objects: readonly BoardObject[], options: CopyOptions): Copies {
  const steps = copySteps(objects, options);
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

/** The same while the board goes on. Few copies are there at once. */
export function copiesInTurns(
  objects: readonly BoardObject[],
  options: CopyOptions,
): Promise<Copies> {
  return inTurns(copySteps(objects, options));
}

function* copySteps(
  objects: readonly BoardObject[],
  { view, by, above, newId, heightOf }: CopyOptions,
): Generator<undefined, Copies> {
  const { operations, texts, copyOf } = yield* cloneSteps(objects, {
    newId,
    by,
    order: { below: above, above: null },
  });
  const copies = new Map(
    operations.flatMap((operation): [Id, BoardObject][] =>
      operation.op === 'create' ? [[operation.object, emptyObject(operation)]] : [],
    ),
  );
  const get = (id: Id) => copies.get(id) ?? view.get(id);
  // Copies are created from bottom to top, as their originals lie.
  const [original] = layerOrder(objects);
  const [copy] = copies.keys();
  const free = [...copies.values()].filter(({ props }) => props.parent === null);
  const originals = new Map(objects.map((each) => [copyOf.get(each.id), each]));
  const height = (id: Id): number | undefined => {
    const shown = originals.get(id) ?? view.get(id);
    return shown === undefined ? undefined : heightOf(shown);
  };
  const holderOf = holderFinder(view);
  const holders = new Map<Id, Id | null>();
  for (const each of free) {
    holders.set(each.id, holderOf(outerRect(each, get, height), new Set([each.id])));
    yield;
  }
  return {
    operations: operations.map((operation) => {
      const parent = holders.get(operation.object) ?? null;
      if (operation.op !== 'create' || parent === null) return operation;
      return withProps(operation, { parent });
    }),
    texts,
    copyOf,
    select: free.map(({ id }) => id),
    pair: original === undefined || copy === undefined ? null : { original: original.id, copy },
  };
}

function emptyObject(operation: CreateOperation): BoardObject {
  return { ...createdObject(operation), texts: {} };
}
