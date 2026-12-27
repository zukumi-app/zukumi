import { orderBetween } from './order.ts';

const lowestKey = '000000';

/**
 * Evenly spread keys between two neighbours, from bottom to top. `null` stands for the open end,
 * there the keys follow the neighbour in whole steps. Without room keys repeat, then the object id
 * decides about the layer.
 */
export function orderRun(below: string | null, above: string | null, count: number): string[] {
  if (below !== null && above !== null) return spread(below, above, count);
  const keys =
    above === null
      ? inSteps(below, count, (last) => orderBetween(last, null))
      : inSteps(above, count, (last) => orderBetween(null, last)).reverse();
  // Whole steps run out at both ends of the range.
  return new Set(keys).size === count ? keys : spread(below ?? lowestKey, above, count);
}

function inSteps(
  start: string | null,
  count: number,
  next: (last: string | null) => string,
): string[] {
  const keys: string[] = [];
  let last = start;
  for (let made = 0; made < count; made += 1) {
    last = next(last);
    keys.push(last);
  }
  return keys;
}

/** Halves the space again and again, which keeps the keys short. */
function spread(below: string, above: string | null, count: number): string[] {
  if (count <= 0) return [];
  const middle = orderBetween(below, above);
  const countBelow = Math.floor((count - 1) / 2);
  return [
    ...spread(below, middle, countBelow),
    middle,
    ...spread(middle, above, count - 1 - countBelow),
  ];
}
