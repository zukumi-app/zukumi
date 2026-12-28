import type { Point } from '@zukumi/model';
import { range } from '../range.ts';

export const NOWHERE: Point = { x: 0, y: 0 };
/** Points in a row that one piece of a ribbon can stand for. More would take long to check. */
const MOST_LEFT_OUT = 24;
/** Cosine of the sharpest turn at which two pieces still meet in a line. Sharper ones are round. */
const SHARPEST_JOINT = 0.5;

export interface RibbonPoint extends Point {
  readonly half: number;
}

/** The ends, and as few points between them as the tolerance allows, in place and in width. */
export function visiblePoints(numbers: Float32Array, tolerance: number): RibbonPoint[] {
  const points = range(numbers.length / 3).map((index): RibbonPoint => ({
    x: numbers[3 * index] ?? 0,
    y: numbers[3 * index + 1] ?? 0,
    half: numbers[3 * index + 2] ?? 0,
  }));
  const kept = points.slice(0, 1);
  let start = 0;
  for (let end = 2; end < points.length; end += 1) {
    const isLong = end - start > MOST_LEFT_OUT;
    if (!isLong && isAlmostStraight(points, start, end, tolerance)) continue;
    start = end - 1;
    kept.push(...points.slice(start, end));
  }
  return points.length > 1 ? [...kept, ...points.slice(-1)] : kept;
}

/** Whether everything between two points lies as close to the straight way as nobody can see. */
function isAlmostStraight(
  points: readonly RibbonPoint[],
  start: number,
  end: number,
  tolerance: number,
): boolean {
  const [from, to] = [points[start], points[end]];
  if (from === undefined || to === undefined) return false;
  const [x, y] = [to.x - from.x, to.y - from.y];
  const squared = x * x + y * y;
  for (let index = start + 1; index < end; index += 1) {
    const point = points[index];
    if (point === undefined) continue;
    const along = (point.x - from.x) * x + (point.y - from.y) * y;
    const share = squared === 0 ? 0 : Math.min(1, Math.max(0, along / squared));
    const distance = Math.hypot(from.x + x * share - point.x, from.y + y * share - point.y);
    const wider = Math.abs(from.half + (to.half - from.half) * share - point.half);
    if (distance > tolerance || wider > tolerance) return false;
  }
  return true;
}

/** Direction of the ribbon where two pieces meet, zero for round ends. */
export function jointOf(
  before: Point | undefined,
  at: RibbonPoint,
  after: Point | undefined,
): Point {
  if (before === undefined || after === undefined) return NOWHERE;
  const [incoming, outgoing] = [directionOf(before, at), directionOf(at, after)];
  const cosine = incoming.x * outgoing.x + incoming.y * outgoing.y;
  if (cosine < SHARPEST_JOINT) return NOWHERE;
  // On the inner side the pieces are shorter. A cut beyond them would leave gaps in the edge.
  const missing = at.half * Math.sqrt((1 - cosine) / (1 + cosine));
  if (missing > Math.min(distanceOf(before, at), distanceOf(at, after))) return NOWHERE;
  return directionOf(NOWHERE, { x: incoming.x + outgoing.x, y: incoming.y + outgoing.y });
}

function distanceOf(from: Point, to: Point): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

function directionOf(from: Point, to: Point): Point {
  const length = distanceOf(from, to);
  return length === 0 ? NOWHERE : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}
