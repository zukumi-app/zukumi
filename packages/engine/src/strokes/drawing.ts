import type { Point, StrokePoint } from '@zukumi/model';
import { range } from '../range.ts';

export type { StrokePoint };

/** Share of a new place in the smoothed one. */
const PLACE_SHARE = 0.65;
const PRESSURE_SHARE = 0.4;
/** Pixels of the screen. */
const SHORTEST_STEP = 0.8;
const SIMPLIFY_TOLERANCE = 0.45;

/** Half of the width of a line at one place. Light pressure thins it, but never to nothing. */
export function halfWidth(width: number, pressure: number): number {
  return (width * (0.35 + 1.1 * pressure)) / 2;
}

/** Turns the places a pen reports into a calm line. */
export class StrokeDrawing {
  readonly #points: StrokePoint[] = [];
  readonly #width: number;
  readonly #zoom: number;
  #smoothed: StrokePoint | null = null;
  #newest: StrokePoint | null = null;

  /** The zoom is in pixels per unit, so that a line looks the same at every zoom. */
  constructor(width: number, zoom: number) {
    this.#width = width;
    this.#zoom = zoom;
  }

  /** The line so far, up to the newest place. */
  get points(): readonly StrokePoint[] {
    const last = this.#points.at(-1);
    const newest = this.#newest;
    if (newest === null || last === undefined || isSamePlace(newest, last)) return this.#points;
    return [...this.#points, newest];
  }

  add(place: StrokePoint): void {
    const before = this.#smoothed;
    const smoothed =
      before === null
        ? place
        : {
            x: before.x + (place.x - before.x) * PLACE_SHARE,
            y: before.y + (place.y - before.y) * PLACE_SHARE,
            pressure: before.pressure + (place.pressure - before.pressure) * PRESSURE_SHARE,
          };
    this.#smoothed = smoothed;
    // The line reaches the pen, but takes its smoothed pressure.
    this.#newest = { ...place, pressure: smoothed.pressure };
    const last = this.#points.at(-1);
    if (last === undefined || distanceBetween(last, smoothed) * this.#zoom >= SHORTEST_STEP) {
      this.#points.push(smoothed);
    }
  }

  /** The finished line without points that nobody would miss. */
  finish(): StrokePoint[] {
    return simplified(this.points, this.#width, SIMPLIFY_TOLERANCE / this.#zoom);
  }
}

/** Ramer-Douglas-Peucker. A point also stays if the width of the line changes there. */
export function simplified(
  points: readonly StrokePoint[],
  width: number,
  tolerance: number,
): StrokePoint[] {
  const kept = new Set([0, points.length - 1]);
  const open: [number, number][] = [[0, points.length - 1]];
  for (let part = open.pop(); part !== undefined; part = open.pop()) {
    const [first, last] = part;
    const [start, end] = [points[first], points[last]];
    if (start === undefined || end === undefined) continue;
    let [farthest, deviation] = [-1, tolerance];
    for (let index = first + 1; index < last; index += 1) {
      const point = points[index];
      if (point === undefined) continue;
      const own = deviationFrom(point, start, end, width);
      if (own > deviation) [farthest, deviation] = [index, own];
    }
    if (farthest === -1) continue;
    kept.add(farthest);
    open.push([first, farthest], [farthest, last]);
  }
  return range(points.length).flatMap((index) => (kept.has(index) ? (points[index] ?? []) : []));
}

/** Distance to the straight line between two points, in place and in width. */
function deviationFrom(
  point: StrokePoint,
  start: StrokePoint,
  end: StrokePoint,
  width: number,
): number {
  const nearest = between(start, end, shareAlong(point, start, end));
  const narrower = halfWidth(width, point.pressure) - halfWidth(width, nearest.pressure);
  return Math.hypot(distanceBetween(point, nearest), narrower);
}

/** Where between two points the nearest place to another one lies, from 0 to 1. */
export function shareAlong(point: Point, start: Point, end: Point): number {
  const [x, y] = [end.x - start.x, end.y - start.y];
  const squared = x ** 2 + y ** 2;
  if (squared === 0) return 0;
  const share = ((point.x - start.x) * x + (point.y - start.y) * y) / squared;
  return Math.min(1, Math.max(0, share));
}

export function between(start: StrokePoint, end: StrokePoint, share: number): StrokePoint {
  return {
    x: start.x + (end.x - start.x) * share,
    y: start.y + (end.y - start.y) * share,
    pressure: start.pressure + (end.pressure - start.pressure) * share,
  };
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function isSamePlace(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}
