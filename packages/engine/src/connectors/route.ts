import type { PathCommand, Point, Rect, Side } from '@zukumi/model';
import { intersects, rectBetween } from '../geometry.ts';
import { bent, elbowPoints, middleOf } from './route-elbow.ts';
import { between, distanceBetween, moved, moveOut, towards } from './route-geometry.ts';
import type { RouteInput } from './route-input.ts';
import { seenFromStart, wayToBoard } from './route-place.ts';

export { distanceToRoute, isSameLine, touches } from './route-lines.ts';

const CORNER_RADIUS = 10;
/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;

/** Way of a connector. The same input always gives the same way. */
export function routeConnector(input: RouteInput): PathCommand[] {
  switch (input.route) {
    case 'straight':
      return roundedPath([input.start, input.end], []);
    case 'curved':
      return curvedPath(input);
    case 'elbow':
      return elbowPath(input);
  }
}

/** The bend with which the middle runs through this point, or level with it. */
export function bendTowards(input: RouteInput, point: Point): number {
  if (input.route === 'straight') return 0;
  const middle = bendPoint({ ...input, bend: 0 });
  const across = acrossMiddle(input);
  return (point.x - middle.x) * across.x + (point.y - middle.y) * across.y;
}

/** Where a person takes hold of the middle to bend the connector. */
export function bendPoint(input: RouteInput): Point {
  const { route, start, end, bend = 0 } = input;
  if (route === 'straight') return between(start, end);
  const across = acrossMiddle(input);
  const by = { x: across.x * bend, y: across.y * bend };
  if (route === 'curved') {
    const [first, second] = controlPoints(input);
    // Halfway along a curve its control points count three times as much as its ends.
    return moved(between(between(start, end), between(first, second), 0.75), by);
  }
  return moved(moved(middleOf(elbowPoints(seenFromStart(input)).points).at, start), by);
}

function acrossMiddle(input: RouteInput): Point {
  if (input.route === 'elbow') {
    return middleOf(elbowPoints(seenFromStart(input)).points).isLevel
      ? { x: 0, y: 1 }
      : { x: 1, y: 0 };
  }
  const { start, end } = input;
  const length = distanceBetween(start, end);
  if (length === 0) return { x: 0, y: 1 };
  return { x: (start.y - end.y) / length, y: (end.x - start.x) / length };
}

function controlPoints({ start, startSide, end, endSide }: RouteInput): [Point, Point] {
  const reach = distanceBetween(start, end) / 2;
  return [
    moveOut(start, startSide ?? sideFacing(start, end), reach),
    moveOut(end, endSide ?? sideFacing(end, start), reach),
  ];
}

function curvedPath(input: RouteInput): PathCommand[] {
  const { start, end, bend = 0 } = input;
  const across = acrossMiddle(input);
  // Both control points together make up three quarters of the middle.
  const by = { x: (across.x * bend) / 0.75, y: (across.y * bend) / 0.75 };
  const [one, other] = controlPoints(input);
  const [first, second] = [moved(one, by), moved(other, by)];
  return [
    ['M', start.x, start.y],
    ['C', first.x, first.y, second.x, second.y, end.x, end.y],
  ];
}

function sideFacing(from: Point, to: Point): Side {
  const [x, y] = [to.x - from.x, to.y - from.y];
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right';
  return y < 0 ? 'top' : 'bottom';
}

function elbowPath(input: RouteInput): PathCommand[] {
  const { points, obstacles } = elbowPoints(seenFromStart(input));
  return wayToBoard(roundedPath(bent(points, input.bend ?? 0), obstacles), input);
}

/** Corners stay sharp where a round one would cut into an obstacle. */
function roundedPath(points: readonly Point[], obstacles: readonly Rect[]): PathCommand[] {
  const [first = { x: 0, y: 0 }] = points;
  const last = points.at(-1) ?? first;
  const path: PathCommand[] = [['M', first.x, first.y]];
  for (const [index, corner] of points.slice(1, -1).entries()) {
    const [before = corner, after = corner] = [points[index], points[index + 2]];
    const radius = Math.min(
      CORNER_RADIUS,
      distanceBetween(before, corner) / 2,
      distanceBetween(corner, after) / 2,
    );
    const [from, to] = [towards(corner, before, radius), towards(corner, after, radius)];
    if (obstacles.some((rect) => intersects(rect, rectBetween(from, to)))) {
      path.push(['L', corner.x, corner.y]);
      continue;
    }
    const control = towards(from, corner, radius * ROUNDNESS);
    const nextControl = towards(to, corner, radius * ROUNDNESS);
    path.push(
      ['L', from.x, from.y],
      ['C', control.x, control.y, nextControl.x, nextControl.y, to.x, to.y],
    );
  }
  path.push(['L', last.x, last.y]);
  return path;
}
