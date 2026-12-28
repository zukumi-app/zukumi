import { tokens } from '@zukumi/design';
import { kinds, type BoardObject, type Id, type Point, type Rect } from '@zukumi/model';
import { centerOf, encloses, grow, intersects, type Size } from '../geometry.ts';
import { range } from '../range.ts';

const { gap: GAP, perRow: PER_ROW } = tokens.boardObjects.series;
/** Rows and columns next to a taken place that are tried before giving up. */
const MOST_STEPS = 200;

/**
 * What new objects must not cover. Frames are there to be filled, and lines run anywhere. The note
 * that only invites to write gives way.
 */
export function takenPlaces(
  entries: Iterable<{ readonly object: BoardObject; readonly rect: Rect }>,
  invitation: Id | null = null,
): Rect[] {
  return [...entries]
    .filter(({ object: { id, kind } }) => {
      const isLine = kind === 'connector' || kind === 'stroke';
      return id !== invitation && !isLine && kinds[kind].abilities.holds !== 'any';
    })
    .map(({ rect }) => rect);
}

/** What new frames must not cover besides: other frames with their titles. */
export function framePlaces(
  entries: Iterable<{ readonly object: BoardObject; readonly extent: Rect }>,
): Rect[] {
  return [...entries].flatMap(({ object, extent }) => (object.kind === 'frame' ? extent : []));
}

/** Nearest place around a point where a rectangle covers nothing. */
export function freePlaceNear(middle: Point, size: Size, taken: readonly Rect[]): Point {
  const start = { x: middle.x - size.width / 2, y: middle.y - size.height / 2 };
  const step = { x: (size.width + GAP) / 2, y: (size.height + GAP) / 2 };
  for (let ring = 0; ring <= MOST_STEPS; ring += 1) {
    const free = placesOfRing(ring)
      .map(({ x, y }) => ({ x: start.x + x * step.x, y: start.y + y * step.y }))
      .find((place) => isFree({ ...place, ...size }, taken));
    if (free === undefined) continue;
    const beside = { ...free, x: pulled({ ...free, ...size }, start, 'x', taken) };
    return { ...beside, y: pulled({ ...beside, ...size }, start, 'y', taken) };
  }
  return start;
}

/**
 * As close to where it was wanted as its neighbours allow, because the steps of large objects are
 * large as well. Whoever looks there should still see both.
 */
function pulled(rect: Rect, wanted: Point, axis: 'x' | 'y', taken: readonly Rect[]): number {
  const [length, across, depth] =
    axis === 'x' ? (['width', 'y', 'height'] as const) : (['height', 'x', 'width'] as const);
  const isForward = wanted[axis] > rect[axis];
  const reach = grow(rect, GAP - 0.5);
  const limits = taken
    .filter((other) => other[across] < reach[across] + reach[depth])
    .filter((other) => other[across] + other[depth] > reach[across])
    .filter((other) => (isForward ? other[axis] > rect[axis] : other[axis] < rect[axis]))
    .map((other) =>
      isForward ? other[axis] - rect[length] - GAP : other[axis] + other[length] + GAP,
    );
  return isForward
    ? Math.max(rect[axis], Math.min(wanted[axis], ...limits))
    : Math.min(rect[axis], Math.max(wanted[axis], ...limits));
}

/** Steps around the start that are equally far away, nearest first. */
function placesOfRing(ring: number): Point[] {
  const steps = range(2 * ring + 1).map((index) => index - ring);
  return steps
    .flatMap((x) => steps.map((y) => ({ x, y })))
    .filter(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) === ring)
    .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
}

/**
 * Place of the next note in a series. After six in a row, or at the edge of the frame or the area
 * they lie on, the next one begins below the first of them. Taken places are skipped in the same
 * direction.
 */
export function nextInSeries(
  from: Rect,
  direction: 'right' | 'below',
  taken: readonly Rect[],
  frame: Rect | null = null,
): Point {
  const grounds = taken.filter((rect) => liesOn(from, rect));
  const others = taken.filter((rect) => !grounds.includes(rect));
  const edges = [...grounds, ...(frame === null ? [] : [frame])].map(({ x, width }) => x + width);
  const step = { x: from.width + GAP, y: from.height + GAP };
  const lastInRow = Math.min(...edges) - from.width;
  let place = { x: from.x, y: from.y };
  let inRow = direction === 'right' ? 1 + neighboursBefore(from, step.x, taken) : 1;
  let rowStart = from.x - (inRow - 1) * step.x;
  for (let tries = 0; tries < MOST_STEPS; tries += 1) {
    if (direction === 'below') {
      place = { x: place.x, y: place.y + step.y };
    } else if (inRow < PER_ROW && place.x + step.x <= lastInRow) {
      place = { x: place.x + step.x, y: place.y };
      inRow += 1;
    } else {
      place = { x: rowStart, y: place.y + step.y };
      rowStart = place.x;
      inRow = 1;
    }
    if (isFree({ ...from, ...place }, others)) break;
  }
  return place;
}

/** Whether something is an area below the note, as in most templates, and not another note. */
function liesOn(note: Rect, area: Rect): boolean {
  return area.width > note.width && area.height > note.height && encloses(area, note);
}

/** How many notes of the same series already stand to the left. */
function neighboursBefore(from: Rect, step: number, taken: readonly Rect[]): number {
  const isTaken = (place: Rect): boolean => taken.some((rect) => isAlmost(rect, place));
  let count = 0;
  while (count < PER_ROW - 1 && isTaken({ ...from, x: from.x - (count + 1) * step })) count += 1;
  return count;
}

/** Notes that were nudged a little still belong to the row. */
function isAlmost(rect: Rect, expected: Rect): boolean {
  const [a, b] = [centerOf(rect), centerOf(expected)];
  return Math.abs(a.x - b.x) <= GAP && Math.abs(a.y - b.y) <= GAP;
}

function isFree(rect: Rect, taken: readonly Rect[]): boolean {
  // Placing next to each other leaves tiny overlaps through rounding.
  const inner = grow(rect, -0.5);
  return !taken.some((other) => intersects(inner, other));
}
