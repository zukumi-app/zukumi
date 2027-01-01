import { rectBetween, type PathCommand, type Point, type Rect, type Side } from '@zukumi/model';
import { intersects } from '../geometry.ts';
import { areLaterPartsHere, later } from '../later/index.ts';
import {
  CORNER_RADIUS,
  between,
  distanceBetween,
  moved,
  moveOut,
  towards,
} from './route-geometry.ts';
import type { RouteInput } from './route-input.ts';
import { curveThrough, middlesOf, type LineGrips } from './route-points.ts';
import { seenFromStart, wayToBoard } from './route-place.ts';
import { courseOf } from './way.ts';

export { distanceToRoute, isSameLine, touches } from './route-lines.ts';

/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;

/** Whether the way has to be searched. Before the code for it is there, such connectors run straight. */
export function isSearched({ route }: RouteInput): boolean {
  return route === 'elbow' && areLaterPartsHere();
}

function shownRoute(input: RouteInput): RouteInput['route'] {
  return input.route === 'elbow' && !isSearched(input) ? 'straight' : input.route;
}

/** Way of a connector. The same input always gives the same way. */
export function routeConnector(input: RouteInput): PathCommand[] {
  const { start, end, points = [] } = input;
  switch (shownRoute(input)) {
    case 'straight':
      return straightThrough([start, ...points, end]);
    case 'curved':
      return points.length === 0 ? curvedPath(input) : curveThrough(input, points);
    case 'elbow':
      return elbowPath(input);
  }
}

/** Where a person takes hold of the line to lead it elsewhere. */
export function gripsOnLine(input: RouteInput): LineGrips {
  const { points = [], bend = 0 } = input;
  const route = shownRoute(input);
  const isBent = bend !== 0 && route !== 'straight';
  if (points.length === 0 && !isBent) return { points: [], gaps: [bendPoint(input)] };
  if (route === 'elbow') return gripsOnElbow(input);
  const way = routeConnector(input);
  if (points.length > 0) return { points, gaps: middlesOf(way) };
  const course = courseOf(way);
  const gaps = [0.25, 0.75].map((share) => course.at(share * course.length));
  return { points: [bendPoint(input)], gaps };
}

function gripsOnElbow(input: RouteInput): LineGrips {
  const seen = seenFromStart(input);
  const { points = [] } = seen;
  const places = points.length > 0 ? points : [bendPoint(seen)];
  const { corners } = elbowCorners(seen);
  const toBoard = (point: Point): Point => moved(point, input.start);
  return {
    points: places.map(toBoard),
    gaps: later().middlesBetween(corners, places).map(toBoard),
  };
}

/** The middle of the way without any points. */
function bendPoint(input: RouteInput): Point {
  const { start, end, bend = 0 } = input;
  const route = shownRoute(input);
  if (route === 'straight') return between(start, end);
  const across = acrossMiddle(input);
  const by = { x: across.x * bend, y: across.y * bend };
  if (route === 'curved') {
    const [first, second] = controlPoints(input);
    // Halfway along a curve its control points count three times as much as its ends.
    return moved(between(between(start, end), between(first, second), 0.75), by);
  }
  const { middleOf, elbowPoints } = later();
  return moved(moved(middleOf(elbowPoints(seenFromStart(input)).points).at, start), by);
}

function acrossMiddle(input: RouteInput): Point {
  if (input.route === 'elbow') {
    const { middleOf, elbowPoints } = later();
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

function straightThrough(points: readonly Point[]): PathCommand[] {
  return points.map(({ x, y }, index) => [index === 0 ? 'M' : 'L', x, y]);
}

function elbowPath(input: RouteInput): PathCommand[] {
  const { corners, obstacles } = elbowCorners(seenFromStart(input));
  return wayToBoard(roundedPath(corners, obstacles, input), input);
}

/** Start, corners and end, and where the corners have to stay sharp. */
function elbowCorners(input: RouteInput): {
  readonly corners: readonly Point[];
  readonly obstacles: readonly Rect[];
} {
  const { bent, elbowPoints, elbowThrough } = later();
  const { points: places = [], bend = 0 } = input;
  if (places.length > 0) {
    // A round corner would miss the point it lies at.
    const obstacles = places.map(({ x, y }) => ({ x: x - 0.5, y: y - 0.5, width: 1, height: 1 }));
    return { corners: elbowThrough(input, places), obstacles };
  }
  const { points, obstacles } = elbowPoints(input);
  return { corners: bent(points, bend, input), obstacles };
}

/** Half of each piece beside a corner belongs to it, but none of it to a tip. */
function radiusAt(
  points: readonly Point[],
  index: number,
  { startTip = 0, endTip = 0 }: Pick<RouteInput, 'startTip' | 'endTip'>,
): number {
  const [before, corner, after] = points.slice(index - 1, index + 2);
  if (before === undefined || corner === undefined || after === undefined) return 0;
  const [first, second] = [distanceBetween(before, corner), distanceBetween(corner, after)];
  const most = Math.min(
    ...[CORNER_RADIUS, first / 2, second / 2],
    first - (index === 1 ? startTip : 0),
    second - (index === points.length - 2 ? endTip : 0),
  );
  return Math.max(0, most);
}

/** Corners stay sharp where a round one would cut into an obstacle, and never bend a tip. */
function roundedPath(
  points: readonly Point[],
  obstacles: readonly Rect[],
  tips: Pick<RouteInput, 'startTip' | 'endTip'> = {},
): PathCommand[] {
  const [first = { x: 0, y: 0 }] = points;
  const last = points.at(-1) ?? first;
  const path: PathCommand[] = [['M', first.x, first.y]];
  for (const [index, corner] of points.slice(1, -1).entries()) {
    const [before = corner, after = corner] = [points[index], points[index + 2]];
    const radius = radiusAt(points, index + 1, tips);
    const [from, to] = [towards(corner, before, radius), towards(corner, after, radius)];
    if (radius === 0 || obstacles.some((rect) => intersects(rect, rectBetween(from, to)))) {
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
