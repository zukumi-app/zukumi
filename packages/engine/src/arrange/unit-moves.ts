import type { Point } from '@zukumi/model';
import type { Unit, Move } from './units.ts';

/** Shorter moves only come from rounding. */
const SHORTEST_MOVE = 0.001;

/** Moves of units to new places. Those that stay are left out. */
export function movesTo(places: Iterable<readonly [Unit, Partial<Point>]>): Move[] {
  return [...places]
    .map(([{ ids, rect }, { x = rect.x, y = rect.y }]) => ({
      ids,
      by: { x: x - rect.x, y: y - rect.y },
    }))
    .filter(({ by }) => Math.abs(by.x) >= SHORTEST_MOVE || Math.abs(by.y) >= SHORTEST_MOVE);
}
