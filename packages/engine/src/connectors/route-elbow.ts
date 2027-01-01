import { rectBetween, sides, type Point, type Rect, type Side } from '@zukumi/model';
import { centerOf, clamp, contains, grow, intersects } from '../geometry.ts';
import {
  CORNER_RADIUS,
  between,
  distanceBetween,
  distanceToSegment,
  lengthAlong,
  moved,
  moveOut,
  opposite,
  pairsOf,
  steps,
  towards,
} from './route-geometry.ts';
import { CLEARANCE, gridAround, type Journey } from './route-grid.ts';
import type { RouteInput } from './route-input.ts';
import { findWay } from './route-search.ts';

const MOST_OBSTACLES = 24;
const OBSTACLE_REACH = 90;
/** Ends closer than this to one level are meant to lie on it. Saved places are rounded to 0.001. */
const SAME_LEVEL = 0.002;

/** One end of the connector, with the object it is at. */
interface End {
  readonly point: Point;
  readonly side: Side | null;
  readonly rect: Rect | null;
  /** Length of the straight piece before the first corner. */
  readonly room: number;
}

/** Between a tip and the corner before it. */
const TIP_GAP = 4;

/** A tip needs a straight piece before the line bends. */
export function roomFor(tip = 0): number {
  return tip === 0 ? CLEARANCE : Math.max(CLEARANCE, tip + CORNER_RADIUS + TIP_GAP);
}

/** Start, corners and end before a person has bent anything. */
export function elbowPoints(input: RouteInput): {
  readonly points: Point[];
  readonly obstacles: readonly Rect[];
} {
  const start: End = {
    ...{ point: input.start, side: input.startSide, rect: input.startRect ?? null },
    room: roomFor(input.startTip),
  };
  const end: End = {
    point: levelled(input.end, input.start),
    side: input.endSide,
    rect: input.endRect ?? null,
    room: roomFor(input.endTip),
  };
  const near = [...nearObstacles(input), ...avoidable(start, end), ...avoidable(end, start)];
  const journey: Journey = {
    from: leave(start, end, near),
    to: leave(end, start, near),
    departure: start.side === null ? null : sides.indexOf(start.side),
    arrival: end.side === null ? null : opposite(sides.indexOf(end.side)),
  };
  // What covers an end of the connector cannot be avoided.
  const obstacles = near.filter(
    (rect) => !contains(rect, journey.from) && !contains(rect, journey.to),
  );
  const ends = { start: start.point, end: end.point };
  const way =
    findWay(gridAround(journey, ends, obstacles), journey) ??
    findWay(gridAround(journey, ends, []), journey) ??
    [];
  return { points: bendsOf([start.point, ...way, end.point]), obstacles };
}

/** Rounding may part two ends on one level by a hair, which would leave a bend too small to draw. */
function levelled(point: Point, other: Point): Point {
  const near = (own: number, its: number): number => (Math.abs(own - its) < SAME_LEVEL ? its : own);
  return { x: near(point.x, other.x), y: near(point.y, other.y) };
}

/** What is connected with something within it cannot be avoided. */
function avoidable({ rect }: End, other: End): Rect[] {
  return rect === null || contains(rect, other.point) ? [] : [rect];
}

/** Moves the middle piece. If it touches an end, the connector leaves there as before. */
export function bent(
  points: readonly Point[],
  bend: number,
  { startTip, endTip }: Pick<RouteInput, 'startTip' | 'endTip'> = {},
): readonly Point[] {
  const [a, b] = middlePiece(points);
  const length = distanceBetween(a, b);
  if (bend === 0 || length === 0) return points;
  const by = isLevel(a, b) ? { x: 0, y: bend } : { x: bend, y: 0 };
  const stubFor = (tip: number | undefined): number => Math.min(roomFor(tip), length / 4);
  const [first, second] = [stubFor(startTip), stubFor(endTip)];
  const [index, last] = [points.indexOf(a), points.length - 2];
  const before = index === 0 ? [a, towards(a, b, first)] : points.slice(0, index);
  const after = index === last ? [towards(b, a, second), b] : points.slice(index + 2);
  const [from, to] = [
    index === 0 ? towards(a, b, first) : a,
    index === last ? towards(b, a, second) : b,
  ];
  return bendsOf([...before, moved(from, by), moved(to, by), ...after]);
}

/** Halfway along, and whether the piece there runs from left to right. */
export function middleOf(points: readonly Point[]): {
  readonly at: Point;
  readonly isLevel: boolean;
} {
  const [a, b] = middlePiece(points);
  return { at: between(a, b), isLevel: isLevel(a, b) };
}

/** The straight piece halfway along. */
function middlePiece(points: readonly Point[]): readonly [Point, Point] {
  const pieces = pairsOf(points);
  let rest = pieces.reduce((sum, [a, b]) => sum + distanceBetween(a, b), 0) / 2;
  const middle = pieces.find(([a, b]) => {
    rest -= distanceBetween(a, b);
    return rest <= 0;
  });
  const [first = { x: 0, y: 0 }] = points;
  return middle ?? [first, first];
}

function isLevel(a: Point, b: Point): boolean {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
}

/** The obstacles that have a say in the way: close to both ends, and not too many. */
export function nearObstacles({ start, end, obstacles }: RouteInput): readonly Rect[] {
  const area = grow(rectBetween(start, end), OBSTACLE_REACH);
  const near = obstacles.filter((rect) => intersects(rect, area));
  if (near.length <= MOST_OBSTACLES) return near;
  return near
    .map((rect) => ({ rect, distance: distanceToSegment(centerOf(rect), start, end) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MOST_OBSTACLES)
    .map(({ rect }) => rect);
}

/** First point away from the object. With little room ahead it lies in the middle of it. */
function leave(
  { point, side, rect, room: most }: End,
  other: End,
  obstacles: readonly Rect[],
): Point {
  if (side === null) return point;
  const edge = rect === null ? point : moveOut(point, side, depthIn(rect, point, side));
  const areFacing =
    other.side !== null && sides.indexOf(other.side) === opposite(sides.indexOf(side));
  const ahead = lengthAlong(side, edge, other.point);
  const rooms = obstacles.map((obstacle) => gapAhead(edge, side, obstacle) / 2);
  if (other.side !== side) rooms.push(areFacing ? ahead / 2 : ahead);
  return moveOut(edge, side, Math.min(most, ...rooms.filter((room) => room > 0)));
}

/** How far it is out of the rectangle. The outline of a shape may lie well within it. */
function depthIn({ x, y, width, height }: Rect, point: Point, side: Side): number {
  const depths = {
    top: point.y - y,
    right: x + width - point.x,
    bottom: y + height - point.y,
    left: point.x - x,
  };
  return Math.max(0, depths[side]);
}

/** Zero if the rectangle does not lie straight ahead. */
function gapAhead(point: Point, side: Side, rect: Rect): number {
  const nearest = {
    x: clamp(point.x, rect.x, rect.x + rect.width),
    y: clamp(point.y, rect.y, rect.y + rect.height),
  };
  const isAside = steps[side].x === 0 ? nearest.x !== point.x : nearest.y !== point.y;
  return isAside ? 0 : lengthAlong(side, point, nearest);
}

/** Leaves out points on the way straight ahead. */
function bendsOf(points: readonly Point[]): Point[] {
  const bends: Point[] = [];
  for (const point of points) {
    const [last, before] = [bends.at(-1), bends.at(-2)];
    if (last?.x === point.x && last.y === point.y) continue;
    if (last !== undefined && before !== undefined && areInLine(before, last, point)) bends.pop();
    bends.push(point);
  }
  return bends;
}

function areInLine(a: Point, b: Point, c: Point): boolean {
  return (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);
}
