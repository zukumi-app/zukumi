import type { PathCommand, Point } from '@zukumi/model';
import { between, distanceBetween, moved, moveOut } from './route-geometry.ts';
import type { RouteInput } from './route-input.ts';
import { courseOf } from './way.ts';

/** What a person can take hold of on a line. */
export interface LineGrips {
  /** Those it leads through. */
  readonly points: readonly Point[];
  /** One place on the line before, between and after them, where another one can be added. */
  readonly gaps: readonly Point[];
}

/** Through all points without a corner. At an object it leaves in the direction of its side. */
export function curveThrough(input: RouteInput, points: readonly Point[]): PathCommand[] {
  const { start, startSide, end, endSide } = input;
  const all = [start, ...points, end];
  const legs = all.slice(1).map((to, index) => {
    const from = all[index] ?? start;
    return { from, to, length: distanceBetween(from, to) };
  });
  const slopes = all.map((_point, index) => slopeBetween(legs[index - 1], legs[index]));
  return [
    ['M', start.x, start.y],
    ...legs.map(({ from, to, length }, index): PathCommand => {
      const leaves = moved(from, scaled(slopes[index], length / 3));
      const arrives = moved(to, scaled(slopes[index + 1], -length / 3));
      const isFirst = index === 0;
      const isLast = index === legs.length - 1;
      const first = isFirst ? leaving(start, startSide, arrives, length) : leaves;
      const second = isLast ? leaving(end, endSide, leaves, length) : arrives;
      return ['C', first.x, first.y, second.x, second.y, to.x, to.y];
    }),
  ];
}

/** Halfway along each piece of a way that has one for every gap between two points. */
export function middlesOf(way: readonly PathCommand[]): Point[] {
  return way.slice(1).map((command, index) => {
    const [x = 0, y = 0] = (way[index] ?? []).slice(-2).map(Number);
    const course = courseOf([['M', x, y], command]);
    return course.at(course.length / 2);
  });
}

interface Leg {
  readonly from: Point;
  readonly to: Point;
  readonly length: number;
}

/** The direction in a point. The shorter piece beside it counts more, so that no curve swings out. */
function slopeBetween(before: Leg | undefined, after: Leg | undefined): Point {
  if (before === undefined || after === undefined) return { x: 0, y: 0 };
  return between(directionOf(before), directionOf(after), shareOf(before.length, after.length));
}

function shareOf(before: number, after: number): number {
  return before + after === 0 ? 0 : before / (before + after);
}

function directionOf({ from, to, length }: Leg): Point {
  return length === 0
    ? { x: 0, y: 0 }
    : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

function scaled(point: Point | undefined, by: number): Point {
  return { x: (point?.x ?? 0) * by, y: (point?.y ?? 0) * by };
}

/** A free end has no direction of its own and leads towards the curve. */
function leaving(end: Point, side: RouteInput['startSide'], next: Point, length: number): Point {
  return side === null ? between(end, next) : moveOut(end, side, length / 2);
}
