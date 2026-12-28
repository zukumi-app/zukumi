import { orderRun } from './order-run.ts';
import { compareLayer, type BoardObject } from './objects.ts';
import type { Id } from './base.ts';

/** From this length on a key is replaced, long before there is no room left. */
const longestKey = 48;
/** New keys leave room for many more. */
const roomyKey = 24;
/** Neighbours below and above that get a new key too, as few as possible. */
const reaches = [0, 1, 2, 4, 8, 16, 32] as const;

/**
 * New layer keys where those of `written` have become too long or equal another one, which would leave
 * no room between them. The order of the layers stays the same.
 */
export function arrangedOrders(
  objects: readonly BoardObject[],
  written: ReadonlySet<Id>,
): ReadonlyMap<Id, string> {
  if (!needsRoom(objects, written)) return new Map();
  const sorted = objects.toSorted(compareLayer);
  const orders = sorted.map(({ props }) => props.order);
  for (const [index, { id }] of sorted.entries()) {
    if (written.has(id) && isTight(orders, index)) makeRoom(orders, index);
  }
  return new Map(
    sorted.flatMap(({ id, props }, index): [Id, string][] => {
      const order = orders[index];
      return order === undefined || order === props.order ? [] : [[id, order]];
    }),
  );
}

function needsRoom(objects: readonly BoardObject[], written: ReadonlySet<Id>): boolean {
  const counts = new Map<string, number>();
  for (const { id, props } of objects) if (written.has(id)) counts.set(props.order, 0);
  if ([...counts.keys()].some((order) => order.length > longestKey)) return true;
  for (const { props } of objects) {
    const count = counts.get(props.order);
    if (count === undefined) continue;
    if (count > 0) return true;
    counts.set(props.order, count + 1);
  }
  return false;
}

function isTight(orders: readonly string[], index: number): boolean {
  const order = orders[index] ?? '';
  return order.length > longestKey || order === orders[index - 1] || order === orders[index + 1];
}

/** Whether no key repeats, not even one of the neighbours. */
function hasDistinctKeys(
  run: readonly string[],
  below: string | null,
  above: string | null,
): boolean {
  return new Set([...run, below ?? '', above ?? 'z'.repeat(7)]).size === run.length + 2;
}

function makeRoom(orders: string[], index: number): void {
  for (const reach of reaches) {
    const start = Math.max(0, index - reach);
    const count = Math.min(orders.length, index + reach + 1) - start;
    const [below = null, above = null] = [orders[start - 1], orders[start + count]];
    const run = orderRun(below, above, count);
    const hasRoom = hasDistinctKeys(run, below, above);
    const isRoomy = hasRoom && run.every((order) => order.length <= roomyKey);
    if (isRoomy || (hasRoom && reach === reaches.at(-1))) orders.splice(start, count, ...run);
    if (isRoomy) return;
  }
}
