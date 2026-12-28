import { orderRun, type BoardObject, type ObjectOf, type Operation } from '@zukumi/model';

export type Frame = BoardObject & ObjectOf<'frame'>;

const isFrame = (object: BoardObject): object is Frame => object.kind === 'frame';

/** In the order people have given them. The id decides between equal ranks, as everywhere. */
export function framesInOrder(objects: Iterable<BoardObject>): Frame[] {
  return [...objects]
    .filter(isFrame)
    .sort((a, b) => compare(a.props.position + a.id, b.props.position + b.id));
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
