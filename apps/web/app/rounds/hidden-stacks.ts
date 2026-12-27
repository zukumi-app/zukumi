import { toCoordinate, type Id, type Operation, type Point } from '@zukumi/model';

/** Far enough apart to see every note. */
const beside = 20;

/**
 * New stacks with nothing but hidden notes in them, and where they would lie. Others would only get
 * an empty one, which tells them that something is hidden.
 */
export function hiddenStacks(
  operations: readonly Operation[],
  isHidden: (operation: Operation) => boolean,
): ReadonlyMap<Id, Point> {
  const [open, hidden] = [new Set<Id | null>(), new Set<Id | null>()];
  for (const operation of operations) {
    if (!('props' in operation)) continue;
    const { parent = null } = operation.props as { parent?: Id | null };
    (isHidden(operation) ? hidden : open).add(parent);
  }
  return new Map(
    operations.flatMap((operation): [Id, Point][] => {
      if (operation.op !== 'create' || operation.kind !== 'stack') return [];
      const { object, props } = operation;
      return hidden.has(object) && !open.has(object) ? [[object, { x: props.x, y: props.y }]] : [];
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
