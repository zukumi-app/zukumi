import {
  orderBetween,
  orderRun,
  type BoardObject,
  type Id,
  type ObjectOf,
  type Operation,
} from '@zukumi/model';

export type Frame = BoardObject & ObjectOf<'frame'>;

const isFrame = (object: BoardObject): object is Frame => object.kind === 'frame';

/** In the order people have given them. The id decides between equal ranks, as everywhere. */
export function framesInOrder(objects: Iterable<BoardObject>): Frame[] {
  return [...objects]
    .filter(isFrame)
    .sort((a, b) => compare(a.props.position + a.id, b.props.position + b.id));
}

/** Moves one frame within the list. Only its own rank changes, unless there is no room for it. */
export function moveFrame(frames: readonly Frame[], from: number, to: number): Operation[] {
  const moved = frames[from];
  const target = Math.min(Math.max(0, to), frames.length - 1);
  if (moved === undefined || target === from) return [];
  const others = frames.toSpliced(from, 1);
  const before = others[target - 1]?.props.position ?? null;
  const after = others[target]?.props.position ?? null;
  if (before === null || after === null || before < after) {
    return [rankOf(moved.id, orderBetween(before, after))];
  }
  const ranks = orderRun(null, null, frames.length);
  return others.toSpliced(target, 0, moved).flatMap(({ id, props }, index): Operation[] => {
    const rank = ranks[index] ?? props.position;
    return rank === props.position ? [] : [rankOf(id, rank)];
  });
}

/** New frames come last in the list, among themselves in the order they bring along. */
export function withNewRanks(
  operations: readonly Operation[],
  objects: () => Iterable<BoardObject>,
): readonly Operation[] {
  const added = operations.filter(isNewFrame);
  if (added.length === 0) return operations;
  const last = framesInOrder(objects()).at(-1)?.props.position ?? null;
  const ranks = orderRun(last, null, added.length);
  const inOrder = added.toSorted((a, b) => compare(a.props.position, b.props.position));
  const rankFor = new Map(inOrder.map(({ object }, index) => [object, ranks[index]]));
  return operations.map((operation) => {
    const position = isNewFrame(operation) ? rankFor.get(operation.object) : undefined;
    return position === undefined || !isNewFrame(operation)
      ? operation
      : { ...operation, props: { ...operation.props, position } };
  });
}

type NewFrame = Extract<Operation, { op: 'create'; kind: 'frame' }>;

function isNewFrame(operation: Operation): operation is NewFrame {
  return operation.op === 'create' && operation.kind === 'frame';
}

function compare(a: string, b: string): number {
  return a < b ? -1 : Number(a > b);
}

/** Everything a frame holds, also within frames in it. */
export function contentOf(
  frame: Id,
  byHolder: ReadonlyMap<Id | null, readonly BoardObject[]>,
): BoardObject[] {
  const found: BoardObject[] = [];
  const waiting = [frame];
  for (const holder of waiting) {
    for (const object of byHolder.get(holder) ?? []) {
      found.push(object);
      waiting.push(object.id);
    }
  }
  return found;
}

/** Where something lands that is let go at this height, given the upper edges and heights of all. */
export function indexAt(y: number, boxes: readonly { top: number; height: number }[]): number {
  const index = boxes.findIndex(({ top, height }) => y < top + height / 2);
  return index === -1 ? boxes.length : index;
}

function rankOf(object: Id, position: string): Operation {
  return { op: 'set', object, props: { position } };
}
