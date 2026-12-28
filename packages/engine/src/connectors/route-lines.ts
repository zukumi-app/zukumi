import type { PathCommand, Point, Rect } from '@zukumi/model';
import { distanceBetween, distanceToSegment, pairsOf } from './route-geometry.ts';

export function distanceToRoute(path: readonly PathCommand[], point: Point): number {
  return Math.min(...pairsOf(linePoints(path)).map(([a, b]) => distanceToSegment(point, a, b)));
}

/** Whether two lines cover each other all the way, also from opposite ends. */
export function isSameLine(one: readonly PathCommand[], other: readonly PathCommand[]): boolean {
  const [points, others] = [linePoints(one), linePoints(other)];
  const covers = (line: readonly Point[]): boolean =>
    line.length === points.length &&
    line.every((point, index) => distanceBetween(point, points[index] ?? point) < 1);
  return covers(others) || covers(others.reverse());
}

/** Whether any part of the line lies within the rectangle. */
export function touches(path: readonly PathCommand[], rect: Rect): boolean {
  return pairsOf(linePoints(path)).some(([a, b]) => reachesInto(rect, a, b));
}

/** Cuts away what lies beyond the sides, and looks whether something of the line is left. */
function reachesInto(rect: Rect, a: Point, b: Point): boolean {
  let [from, to] = [0, 1];
  for (const [start, end, least, most] of [
    [a.x, b.x, rect.x, rect.x + rect.width],
    [a.y, b.y, rect.y, rect.y + rect.height],
  ] as const) {
    if (start === end) {
      if (start < least || start > most) return false;
      continue;
    }
    const shares = [(least - start) / (end - start), (most - start) / (end - start)];
    from = Math.max(from, Math.min(...shares));
    to = Math.min(to, Math.max(...shares));
  }
  return from <= to;
}

/** The path as points on straight lines. */
function linePoints(path: readonly PathCommand[]): Point[] {
  const points: Point[] = [];
  for (const command of path) {
    if (command[0] === 'Z') continue;
    if (command[0] === 'C') {
      const [, x1, y1, x2, y2, x, y] = command;
      const start = points.at(-1) ?? { x: x1, y: y1 };
      points.push(...curvePoints(start, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }));
    } else {
      points.push({ x: command[1], y: command[2] });
    }
  }
  return points;
}

/** Points on a curve after its start, close enough together to look round. */
function curvePoints(start: Point, first: Point, second: Point, end: Point): Point[] {
  const length =
    distanceBetween(start, first) + distanceBetween(first, second) + distanceBetween(second, end);
  const count = Math.ceil(2 * Math.sqrt(length)) + 1;
  const points: Point[] = [];
  for (let step = 1; step <= count; step += 1) {
    const share = step / count;
    const rest = 1 - share;
    const weights = [rest ** 3, 3 * rest ** 2 * share, 3 * rest * share ** 2, share ** 3] as const;
    points.push({
      x: weights[0] * start.x + weights[1] * first.x + weights[2] * second.x + weights[3] * end.x,
      y: weights[0] * start.y + weights[1] * first.y + weights[2] * second.y + weights[3] * end.y,
    });
  }
  return points;
}
