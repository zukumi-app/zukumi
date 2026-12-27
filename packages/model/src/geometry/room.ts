import { tokens } from '@zukumi/design';
import { type Point, type Rect } from '../base.ts';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Distance between objects placed next to each other. */
export const placeGap = tokens.boardObjects.series.gap;
/** Rings of places around the wanted one that are tried. */
const mostRings = 30;
/** Placing next to each other leaves tiny overlaps through rounding. */
const tolerance = 0.5;

/** The place nearest to the wanted one that is within the area and covers nothing, if there is one. */
export function freePlaceIn(
  area: Rect,
  wanted: Point,
  size: Size,
  taken: readonly Rect[],
): Point | null {
  const farthest = {
    x: Math.max(area.x, area.x + area.width - size.width),
    y: Math.max(area.y, area.y + area.height - size.height),
  };
  const start = {
    x: Math.min(farthest.x, Math.max(area.x, wanted.x)),
    y: Math.min(farthest.y, Math.max(area.y, wanted.y)),
  };
  const step = { x: (size.width + placeGap) / 2, y: (size.height + placeGap) / 2 };
  for (let ring = 0; ring <= mostRings; ring += 1) {
    const free = stepsOfRing(ring)
      .map(({ x, y }) => ({ x: start.x + x * step.x, y: start.y + y * step.y }))
      .filter(({ x, y }) => x >= area.x && y >= area.y && x <= farthest.x && y <= farthest.y)
      .find((place) => isFree({ ...place, ...size }, taken));
    if (free !== undefined) return free;
  }
  return null;
}

/** Steps around the start that are equally far away, nearest first. */
function stepsOfRing(ring: number): Point[] {
  const steps = Array.from({ length: 2 * ring + 1 }, (_, index) => index - ring);
  return steps
    .flatMap((x) => steps.map((y) => ({ x, y })))
    .filter(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) === ring)
    .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
}

/**
 * Places for a number of equal objects in rows from the top left corner of the area. Taken places are
 * left out. If the area is full, the rows go on below it.
 */
export function placesInRows(
  area: Rect,
  size: Size,
  count: number,
  taken: readonly Rect[],
): Point[] {
  const step = { x: size.width + placeGap, y: size.height + placeGap };
  const perRow = Math.max(1, Math.floor((area.width - placeGap) / step.x));
  const places: Point[] = [];
  for (let index = 0; places.length < count; index += 1) {
    const place = {
      x: area.x + placeGap + (index % perRow) * step.x,
      y: area.y + placeGap + Math.floor(index / perRow) * step.y,
    };
    if (isFree({ ...place, ...size }, taken)) places.push(place);
  }
  return places;
}

export function isFree(rect: Rect, taken: readonly Rect[]): boolean {
  return !taken.some((other) => overlaps(rect, other));
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x + tolerance < b.x + b.width &&
    b.x + tolerance < a.x + a.width &&
    a.y + tolerance < b.y + b.height &&
    b.y + tolerance < a.y + a.height
  );
}
