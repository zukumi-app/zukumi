import { orderRun, type DocumentView, type Id, type SentOperation } from '@zukumi/model';
import { hasProps, withProps, type PropsOperation } from './changed-operation';

/** A change that gives an object a layer. */
interface Layered {
  readonly operation: PropsOperation;
  readonly order: string;
}

/**
 * Gives open objects the layers they would have without the own hidden notes. The keys of layers are
 * counted, so a gap would tell everybody how many notes the person has hidden.
 */
export function openOrders(
  operations: readonly SentOperation[],
  board: DocumentView,
): readonly SentOperation[] {
  const layered = operations.flatMap((operation) => layeredBy(operation) ?? []);
  if (layered.length === 0) return operations;
  const moving = new Set(layered.map(({ operation }) => operation.object));
  const taken = [...board.ids()]
    .filter((id) => !moving.has(id))
    .flatMap((id) => orderOf(id, board) ?? [])
    .toSorted(compare);
  const slots = Map.groupBy(
    layered.toSorted((a, b) => compare(a.order, b.order)),
    ({ order }) => taken.findLastIndex((other) => other <= order),
  );
  const orders = new Map<SentOperation, string | null>();
  for (const [index, group] of slots) {
    const [below, above] = [taken[index] ?? null, taken[index + 1] ?? null];
    const isThere = liesBetween(group, below, above, board);
    const run = isThere ? [] : orderRun(below, above, group.length);
    for (const [place, { operation }] of group.entries()) {
      orders.set(operation, run[place] ?? null);
    }
  }
  return operations.flatMap((operation) => {
    const order = orders.get(operation);
    return order === undefined ? [operation] : withOrder(operation, order);
  });
}

function layeredBy(operation: SentOperation): Layered | null {
  if (!hasProps(operation)) return null;
  const { order } = operation.props;
  return typeof order === 'string' ? { operation, order } : null;
}

function orderOf(id: Id, board: DocumentView): string | undefined {
  return board.get(id)?.props.order;
}

/** Without the hidden notes nobody would have moved them to another layer. */
function liesBetween(
  group: readonly Layered[],
  below: string | null,
  above: string | null,
  board: DocumentView,
): boolean {
  const before = group.map(({ operation }) => orderOf(operation.object, board));
  return before.every((order, index) => {
    if (order === undefined) return false;
    const last = before[index - 1] ?? below;
    return (last === null || order > last) && (above === null || order < above);
  });
}

/** `null` leaves the layer as it is. */
function withOrder(operation: SentOperation, order: string | null): SentOperation[] {
  if (!hasProps(operation)) return [operation];
  if (order !== null) return [withProps(operation, { order })];
  // What is new always gets a layer of its own.
  if (operation.op === 'create') return [operation];
  const others = Object.entries(operation.props).filter(([name]) => name !== 'order');
  return others.length === 0 ? [] : [{ ...operation, props: Object.fromEntries(others) }];
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
