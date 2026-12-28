import { tokens } from '@zukumi/design';
import type { Point, Rect } from '@zukumi/model';
import type { Size } from '../geometry.ts';
import { freePlaceNear } from '../scene/placement.ts';
import { range } from '../range.ts';

const { gap: GAP, perRow: PER_ROW } = tokens.boardObjects.series;

/** Free places for a block of equal objects around a point, row by row from the top left. */
export function blockPlaces(
  middle: Point,
  size: Size,
  count: number,
  taken: readonly Rect[],
): Point[] {
  if (count <= 0) return [];
  const step = { x: size.width + GAP, y: size.height + GAP };
  const [columns, rows] = [Math.min(count, PER_ROW), Math.ceil(count / PER_ROW)];
  const block = { width: columns * step.x - GAP, height: rows * step.y - GAP };
  const start = freePlaceNear(middle, block, taken);
  return range(count).map((index) => ({
    x: start.x + (index % PER_ROW) * step.x,
    y: start.y + Math.floor(index / PER_ROW) * step.y,
  }));
}
