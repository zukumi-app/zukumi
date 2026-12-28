import type { Point, Rect } from '@zukumi/model';

/** What a place offers along an axis. The kind of place counts first, then the shorter distance. */
type Fit = readonly [kind: number, distance: number];

const BETWEEN_NEIGHBOURS = 0;
const BEFORE_NEIGHBOUR = 1;
const BEFORE_ANYTHING = 2;
const BEHIND_EVERYTHING = 3;

/** Whether objects at this point should move apart sideways or downwards, by what lies around it. */
export function roomAxisAt(point: Point, rects: readonly Rect[]): 'x' | 'y' {
  const [sideways, downwards] = [fitAlong('x', point, rects), fitAlong('y', point, rects)];
  const isBetter =
    downwards[0] === sideways[0] ? downwards[1] < sideways[1] : downwards[0] < sideways[0];
  return isBetter ? 'y' : 'x';
}

function fitAlong(axis: 'x' | 'y', point: Point, rects: readonly Rect[]): Fit {
  let [before, after, anywhere] = [Infinity, Infinity, Infinity];
  for (const rect of rects) {
    const [start, end] = spanOf(rect, axis);
    // The middle decides what moves, so it also decides here.
    const isBeyond = (start + end) / 2 > point[axis];
    const distance = Math.max(0, isBeyond ? start - point[axis] : point[axis] - end);
    if (isBeyond) anywhere = Math.min(anywhere, distance);
    const across = axis === 'x' ? 'y' : 'x';
    const [near, far] = spanOf(rect, across);
    if (point[across] < near || point[across] > far) continue;
    if (isBeyond) after = Math.min(after, distance);
    else before = Math.min(before, distance);
  }
  return fitWithin(before, after, anywhere);
}

/** From the distances to the closest things before and after, and to whatever follows anywhere. */
function fitWithin(before: number, after: number, anywhere: number): Fit {
  if (after === Infinity) {
    return anywhere === Infinity ? [BEHIND_EVERYTHING, 0] : [BEFORE_ANYTHING, anywhere];
  }
  return before === Infinity ? [BEFORE_NEIGHBOUR, after] : [BETWEEN_NEIGHBOURS, before + after];
}

function spanOf({ x, y, width, height }: Rect, axis: 'x' | 'y'): readonly [number, number] {
  return axis === 'x' ? [x, x + width] : [y, y + height];
}
