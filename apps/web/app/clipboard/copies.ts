import {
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
import { cloneOperations } from '@zukumi/model/text';
import type { LastCopy } from './repeat-offset';

export interface Copies {
  readonly operations: readonly Operation[];
  readonly texts: readonly OwnText[];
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
  newId(): Id;
}

/** Copies with their text, connected among themselves, and held by the frame they come to lie in. */
export function copiesOf(
  objects: readonly BoardObject[],
  { view, by, above, newId }: CopyOptions,
): Copies {
  const { operations, texts } = cloneOperations(objects, {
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
  const holderOf = holderFinder(view);
  const holders = new Map(
    free.map((copy) => [copy.id, holderOf(outerRect(copy, get), new Set([copy.id]))]),
  );
  return {
    operations: operations.map((operation) => {
      const parent = holders.get(operation.object) ?? null;
      if (operation.op !== 'create' || parent === null) return operation;
      // Every kind has a holder, only the compiler loses the kind in the copy.
      return { ...operation, props: { ...operation.props, parent } } as CreateOperation;
    }),
    texts,
    select: free.map(({ id }) => id),
    pair: original === undefined || copy === undefined ? null : { original: original.id, copy },
  };
}

function emptyObject({ object: id, kind, props }: CreateOperation): BoardObject {
  // Kind and properties come from the same operation.
  return { id, kind, props, texts: {}, createdSeq: 0, changedSeqs: {} } as unknown as BoardObject;
}
