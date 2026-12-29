import type { Point, Rect } from '@zukumi/model';

export interface Size {
  readonly width: number;
  readonly height: number;
}

const gap = 12;
const distanceToEdge = 24;

/**
 * Place of the notices on a board: above the toolbar in the middle, else at the side, else at the
 * upper edge. They cover the selection only if it leaves no room at all, and a bar only if they
 * would not be in sight otherwise.
 */
export function placeNotices(
  size: Size,
  canvas: Size,
  bars: readonly Rect[],
  selection: readonly Rect[],
): Point {
  const middle = { x: (canvas.width - size.width) / 2, y: 0 };
  const columns = [middle.x, gap, canvas.width - size.width - gap];
  const places = [
    ...columns.map((x) => ({ x, y: lowest(x, size, canvas, bars) })),
    ...columns.map((x) => ({ x, y: highest(x, size, bars) })),
  ];
  const isFree = (place: Point) =>
    place.y >= 0 &&
    place.y + size.height <= canvas.height &&
    !selection.some((area) => touches({ ...place, ...size }, area));
  return places.find(isFree) ?? inSight(places[0] ?? middle, size, canvas);
}

/** If there are more than fit, the newest one at the lower end stays in sight. */
function inSight({ x, y }: Point, size: Size, canvas: Size): Point {
  return { x, y: Math.min(Math.max(gap, y), canvas.height - gap - size.height) };
}

/** The lowest place in a column that no bar needs. */
function lowest(x: number, size: Size, canvas: Size, bars: readonly Rect[]): number {
  let y = canvas.height - distanceToEdge - size.height;
  for (const bar of bars.toSorted((a, b) => b.y - a.y)) {
    if (touches({ x, y, ...size }, bar)) y = bar.y - gap - size.height;
  }
  return y;
}

function highest(x: number, size: Size, bars: readonly Rect[]): number {
  let y = gap;
  for (const bar of bars.toSorted((a, b) => a.y - b.y)) {
    if (touches({ x, y, ...size }, bar)) y = bar.y + bar.height + gap;
  }
  return y;
}

/** Closer than the usual distance counts as well. */
function touches(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}
