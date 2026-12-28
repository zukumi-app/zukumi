import type { PathCommand, Point, Rect } from '@zukumi/model';
import { range } from './range.ts';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Fine enough for every zoom, and short in the document. */
export function rounded(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Like in style sheets: a, b, c, d, and the way along x and y. */
export type Matrix = readonly [number, number, number, number, number, number];

export function transformed([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point {
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

/** The point that `transformed` would bring here. Only for matrices that turn and move. */
export function untransformed([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point {
  return { x: a * (x - e) + b * (y - f), y: c * (x - e) + d * (y - f) };
}

/** Something within the matrix that has a place of its own, and turns around it in radians. */
export function placedAt(
  matrix: Matrix,
  { x, y, turn = 0 }: Point & { readonly turn?: number },
): Matrix {
  const [a, b, c, d] = matrix;
  const at = transformed(matrix, { x, y });
  if (turn === 0) return [a, b, c, d, at.x, at.y];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return [a * cos + c * sin, b * cos + d * sin, c * cos - a * sin, d * cos - b * sin, at.x, at.y];
}

export function centerOf(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** Also a point up to this far beside the rectangle. */
export function contains(rect: Rect, point: Point, reach = 0): boolean {
  return (
    point.x >= rect.x - reach &&
    point.x <= rect.x + rect.width + reach &&
    point.y >= rect.y - reach &&
    point.y <= rect.y + rect.height + reach
  );
}

/** Touching edges do not count. */
export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function isSameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export function encloses(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

export function grow(rect: Rect, by: number): Rect {
  return {
    x: rect.x - by,
    y: rect.y - by,
    width: rect.width + 2 * by,
    height: rect.height + 2 * by,
  };
}

export function moved(rect: Rect, by: Point): Rect {
  return { ...rect, x: rect.x + by.x, y: rect.y + by.y };
}

export function union(rects: Iterable<Rect>): Rect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return left > right ? null : { x: left, y: top, width: right - left, height: bottom - top };
}

/** The closest places to a point on the lines that run through another one, one every 45 degrees. */
export function placesInSteps(from: Point, { x, y }: Point): [Point, ...Point[]] {
  const falling = (x - from.x + y - from.y) / 2;
  const rising = (x - from.x - (y - from.y)) / 2;
  return [
    { x, y: from.y },
    { x: from.x, y },
    { x: from.x + falling, y: from.y + falling },
    { x: from.x + rising, y: from.y - rising },
  ];
}

/** The first one if several are equally close. */
export function closestTo<P extends Point>({ x, y }: Point, places: readonly [P, ...P[]]): P {
  const distanceOf = (place: Point): number => Math.hypot(place.x - x, place.y - y);
  return places.reduce((best, place) => (distanceOf(place) < distanceOf(best) ? place : best));
}

/** Around all points of a path. Curves never leave the hull of their control points. */
export function boundsOf(path: readonly PathCommand[]): Rect | null {
  return union(
    path.flatMap(([, ...numbers]) =>
      range(numbers.length / 2).map((index) => ({
        x: numbers[2 * index] ?? 0,
        y: numbers[2 * index + 1] ?? 0,
        width: 0,
        height: 0,
      })),
    ),
  );
}

/** The rectangle between two opposite corners, in any order. */
export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function clamp(value: number, least: number, most: number): number {
  return Math.min(most, Math.max(least, value));
}
