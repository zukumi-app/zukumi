import { orderRun, type DocumentView, type Id, type Operation } from '@zukumi/model';

/** A change that gives an object a layer. */
interface Layered {
  readonly operation: Extract<Operation, { op: 'create' | 'set' }>;
  readonly order: string;
}

/**
 * Gives open objects the layers they would have without the own hidden notes. The keys of layers are
 * counted, so a gap would tell everybody how many notes the person has hidden.
 */
export function openOrders(
  operations: readonly Operation[],
  board: DocumentView,
): readonly Operation[] {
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
  const orders = new Map<Operation, string | null>();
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

function layeredBy(operation: Operation): Layered | null {
  if (operation.op !== 'create' && operation.op !== 'set') return null;
  const { order } = operation.props as { order?: unknown };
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
function withOrder(operation: Operation, order: string | null): Operation[] {
  if (operation.op !== 'create' && operation.op !== 'set') return [operation];
  const { order: _wanted, ...others } = operation.props as Record<string, unknown>;
  if (order !== null) return [{ ...operation, props: { ...others, order } } as Operation];
  if (Object.keys(others).length === 0) return [];
  return [{ ...operation, props: others } as Operation];
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
