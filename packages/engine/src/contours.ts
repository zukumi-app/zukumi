import type { PathCommand, Point } from '@zukumi/model';
import { range } from './range.ts';

/** Points without repetition. A closed contour does not name its first point again. */
export interface Contour {
  readonly points: readonly Point[];
  readonly isClosed: boolean;
}

export function contoursOf(path: readonly PathCommand[], tolerance: number): Contour[] {
  const contours: { points: Point[]; isClosed: boolean }[] = [];
  for (const command of path) {
    if (command[0] === 'M') contours.push({ points: [], isClosed: false });
    const current = contours.at(-1);
    if (current === undefined) throw new Error('A path begins with a place to start from');
    if (command[0] === 'Z') {
      current.isClosed = true;
    } else if (command[0] === 'C') {
      const [, x1, y1, x2, y2, x, y] = command;
      const start = current.points.at(-1) ?? { x: x1, y: y1 };
      const [first, second, end] = [
        { x: x1, y: y1 },
        { x: x2, y: y2 },
        { x, y },
      ];
      current.points.push(...curvePoints(start, { first, second, end }, tolerance));
    } else if (command[0] === 'Q') {
      const [, controlX, controlY, x, y] = command;
      const start = current.points.at(-1) ?? { x: controlX, y: controlY };
      // The same curve with two control points.
      const towardsControl = (from: Point): Point => ({
        x: from.x + ((controlX - from.x) * 2) / 3,
        y: from.y + ((controlY - from.y) * 2) / 3,
      });
      const end = { x, y };
      const [first, second] = [towardsControl(start), towardsControl(end)];
      current.points.push(...curvePoints(start, { first, second, end }, tolerance));
    } else {
      current.points.push({ x: command[1], y: command[2] });
    }
  }
  return contours.map(withoutRepetition).filter(({ points }) => points.length >= 2);
}

/** Points on a curve after its start, just enough for the tolerance. */
function curvePoints(
  start: Point,
  { first, second, end }: { readonly first: Point; readonly second: Point; readonly end: Point },
  tolerance: number,
): Point[] {
  const bend = Math.max(
    Math.hypot(start.x - 2 * first.x + second.x, start.y - 2 * first.y + second.y),
    Math.hypot(first.x - 2 * second.x + end.x, first.y - 2 * second.y + end.y),
  );
  const count = Math.max(1, Math.ceil(Math.sqrt((6 * bend) / (8 * tolerance))));
  return range(count).map((index) => {
    const share = (index + 1) / count;
    const rest = 1 - share;
    const [a, b, c, d] = [rest ** 3, 3 * rest ** 2 * share, 3 * rest * share ** 2, share ** 3];
    return {
      x: a * start.x + b * first.x + c * second.x + d * end.x,
      y: a * start.y + b * first.y + c * second.y + d * end.y,
    };
  });
}

function withoutRepetition({ points, isClosed }: Contour): Contour {
  const distinct = points.filter(
    (point, index) => index === 0 || !isSame(point, points[index - 1]),
  );
  const isRepeated = isClosed && distinct.length > 1 && isSame(distinct.at(-1), distinct[0]);
  const kept = isRepeated ? distinct.slice(0, -1) : distinct;
  return { points: kept, isClosed: isClosed && kept.length > 2 };
}

function isSame(a: Point | undefined, b: Point | undefined): boolean {
  return a !== undefined && b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
}

export function pairsOf<T>(items: readonly T[], isClosed: boolean): (readonly [T, T])[] {
  const [first] = items;
  const followers = isClosed && first !== undefined ? [...items.slice(1), first] : items.slice(1);
  return followers.flatMap((follower, index) => {
    const item = items[index];
    return item === undefined ? [] : [[item, follower] as const];
  });
}

export function directionOf(from: Point, to: Point): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return length === 0
    ? { x: 0, y: 0 }
    : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

export function isClockwise(points: readonly Point[]): boolean {
  return pairsOf(points, true).reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0) > 0;
}
