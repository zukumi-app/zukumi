import { toCoordinate, type Id, type SentOperation, type Point } from '@zukumi/model';
import { hasProps } from './changed-operation';

/** Far enough apart to see every note. */
const beside = 20;

/**
 * New stacks with nothing but hidden notes in them, and where they would lie. Others would only get
 * an empty one, which tells them that something is hidden.
 */
export function hiddenStacks(
  operations: readonly SentOperation[],
  isHidden: (operation: SentOperation) => boolean,
): ReadonlyMap<Id, Point> {
  const [open, hidden] = [new Set<Id | null>(), new Set<Id | null>()];
  for (const operation of operations) {
    if (!hasProps(operation)) continue;
    const { parent } = operation.props;
    (isHidden(operation) ? hidden : open).add(typeof parent === 'string' ? parent : null);
  }
  return new Map(
    operations.flatMap((operation): [Id, Point][] => {
      if (operation.op !== 'create' || operation.kind !== 'stack') return [];
      const { object } = operation;
      const { x, y } = operation.props;
      if (typeof x !== 'number' || typeof y !== 'number') return [];
      return hidden.has(object) && !open.has(object) ? [[object, { x, y }]] : [];
    }),
  );
}

export interface LoosePlace extends Point {
  readonly parent: null;
  readonly rank: null;
}

/** The notes of such stacks lie next to each other where the stack would have been. */
export function placesOutside(
  notes: readonly { readonly id: Id; readonly parent: Id | null }[],
  stacks: ReadonlyMap<Id, Point>,
): ReadonlyMap<Id, LoosePlace> {
  const byStack = Map.groupBy(notes, ({ parent }) => parent);
  return new Map(
    [...stacks].flatMap(([stack, { x, y }]) =>
      (byStack.get(stack) ?? []).map(({ id }, index): [Id, LoosePlace] => [
        id,
        {
          x: toCoordinate(x + index * beside),
          y: toCoordinate(y + index * beside),
          parent: null,
          rank: null,
        },
      ]),
    ),
  );
}
