import type { Point, Rect, Side } from '@zukumi/model';
import { grow, intersects, moved } from '../geometry.ts';

/** Between objects that follow each other. */
export const GAP = 80;
/** Taken places that are skipped before giving up. */
const MOST_STEPS = 200;

/**
 * Place for an equal object next to another one. Taken places are skipped in the same direction.
 * Where a branch already lies, the next one goes beside it, in turns on both of its sides.
 */
export function followingPlace(
  from: Rect,
  side: Side,
  taken: readonly Rect[],
  branches: readonly Rect[] = [],
): Point {
  const step = {
    top: { x: 0, y: -from.height - GAP },
    right: { x: from.width + GAP, y: 0 },
    bottom: { x: 0, y: from.height + GAP },
    left: { x: -from.width - GAP, y: 0 },
  }[side];
  let place = moved(from, step);
  for (let steps = 1; steps < MOST_STEPS && !isFree(place, taken); steps += 1) {
    if (!isFree(place, branches)) return placeBesideBranch(place, side, taken);
    place = moved(place, step);
  }
  return { x: place.x, y: place.y };
}

function placeBesideBranch(branch: Rect, side: Side, taken: readonly Rect[]): Point {
  const isRow = side === 'left' || side === 'right';
  const step = isRow ? { x: 0, y: branch.height + GAP } : { x: branch.width + GAP, y: 0 };
  let place = branch;
  for (let steps = 1; steps < MOST_STEPS && !isFree(place, taken); steps += 1) {
    const by = steps % 2 === 1 ? (steps + 1) / 2 : -steps / 2;
    place = moved(branch, { x: step.x * by, y: step.y * by });
  }
  return { x: place.x, y: place.y };
}

function isFree(rect: Rect, taken: readonly Rect[]): boolean {
  // Objects next to each other overlap a little through rounding.
  const inner = grow(rect, -0.5);
  return !taken.some((other) => intersects(inner, other));
}
