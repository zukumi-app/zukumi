import { tokens } from '@zukumi/design';
import type { Point, Rect } from '../base.ts';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Distance between objects placed next to each other. */
export const placeGap = tokens.boardObjects.series.gap;
/** Rings of places around the wanted one that are tried. */
const mostRings = 30;
/** Rings that are tried place by place. Mostly one of them is free, and then nothing else is worked out. */
const closeRings = 2;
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
  const placeAt = (steps: Point): Point => ({
    x: start.x + steps.x * step.x,
    y: start.y + steps.y * step.y,
  });
  const isInside = (steps: Point): boolean => {
    const { x, y } = placeAt(steps);
    return x >= area.x && y >= area.y && x <= farthest.x && y <= farthest.y;
  };
  const close = stepsOfRings(0, closeRings)
    .filter(isInside)
    .find((steps) => isFree({ ...placeAt(steps), ...size }, taken));
  if (close !== undefined) return placeAt(close);

  const grid = Array.from({ length: 2 * mostRings + 1 }, (_, index) => index - mostRings);
  const isCovered = coveredPlaces(
    grid.map((x) => placeAt({ x, y: 0 }).x),
    grid.map((y) => placeAt({ x: 0, y }).y),
    size,
    taken,
  );
  const far = stepsOfRings(closeRings + 1, mostRings)
    .filter(isInside)
    .find(({ x, y }) => !isCovered(x + mostRings, y + mostRings));
  return far === undefined ? null : placeAt(far);
}

/**
 * Tells for every place of a grid whether something covers it. Looks at each object only once, however
 * many places there are, because somebody waits for the board meanwhile.
 */
function coveredPlaces(
  columns: readonly number[],
  rows: readonly number[],
  size: Size,
  taken: readonly Rect[],
): (column: number, row: number) => boolean {
  const width = columns.length + 1;
  const counts = new Int32Array(width * (rows.length + 1));
  const at = (index: number): number => counts[index] ?? 0;
  const add = (column: number, row: number, value: number): void => {
    const index = row * width + column;
    counts[index] = at(index) + value;
  };
  // Marks only the corners of what an object covers. The sums below fill the space between them.
  for (const { x, y, width: across, height: down } of taken) {
    const [left, right] = coveredBy(columns, size.width, x, x + across);
    const [top, bottom] = coveredBy(rows, size.height, y, y + down);
    if (left >= right || top >= bottom) continue;
    add(left, top, 1);
    add(right, top, -1);
    add(left, bottom, -1);
    add(right, bottom, 1);
  }
  // Nothing reaches behind the last column, so the end of one row adds nothing to the next.
  for (const index of counts.keys()) {
    counts[index] = at(index) + at(index - 1) + at(index - width) - at(index - width - 1);
  }
  return (column, row) => at(row * width + column) > 0;
}

/** The first of the ascending places that reaches into the range, and the first one behind it. */
function coveredBy(
  places: readonly number[],
  length: number,
  from: number,
  to: number,
): readonly [first: number, end: number] {
  return [
    firstWhere(places, (place) => from + tolerance < place + length),
    firstWhere(places, (place) => place + tolerance >= to),
  ];
}

/** For a condition that stays true once it is. */
function firstWhere(places: readonly number[], isTrue: (place: number) => boolean): number {
  let [low, high] = [0, places.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isTrue(places[middle] ?? Infinity)) high = middle;
    else low = middle + 1;
  }
  return low;
}

function stepsOfRings(first: number, last: number): Point[] {
  const rings = Array.from({ length: last - first + 1 }, (_, index) => first + index);
  return rings.flatMap(stepsOfRing);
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
