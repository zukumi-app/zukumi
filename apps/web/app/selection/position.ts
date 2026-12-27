import type { Point, Rect } from '@zukumi/model';

/** Place of an area in whole units, as people read and enter it. */
export function positionOf({ x, y }: Rect): Point {
  return { x: Math.round(x), y: Math.round(y) };
}

/** Offset that brings the area to the place. A value left as shown moves nothing. */
export function positionOffset(moved: Rect, to: Point): Point {
  const shown = positionOf(moved);
  return { x: to.x - shown.x, y: to.y - shown.y };
}
