import { sides, type Point, type Side } from '@zukumi/model';
import {
  between,
  distanceBetween,
  distanceToSegment,
  moveOut,
  opposite,
  pairsOf,
} from './route-geometry.ts';
import { roomFor } from './route-elbow.ts';
import type { RouteInput } from './route-input.ts';

const TURN = 1;
/** A line that comes back on itself hides where it leads. */
const REVERSAL = 10;
/** Rather between two points than in one of them. */
const TURN_IN_POINT = 0.1;
/** Finer than anybody can see. */
const ON_THE_LINE = 0.01;

/** The best way so far among those that arrive in the same direction. */
interface Attempt {
  /** Index of a side, null before the line leads anywhere. */
  readonly heading: number | null;
  readonly cost: number;
  readonly points: readonly Point[];
}

/** With right angles through all points, with as few corners as possible. */
export function elbowThrough(input: RouteInput, points: readonly Point[]): Point[] {
  const { start, startSide, startTip, end, endSide, endTip } = input;
  const out = stubOf(start, startSide, startTip);
  const back = stubOf(end, endSide, endTip);
  const heading = startSide === null ? null : sides.indexOf(startSide);
  let attempts: readonly Attempt[] = [{ heading, cost: 0, points: [start, out] }];
  for (const to of [...points, back]) {
    attempts = bestOf(attempts.flatMap((each) => ledTo(each, to)));
  }
  const arrival = endSide === null ? null : opposite(sides.indexOf(endSide));
  const totalOf = (each: Attempt): number => each.cost + costOf(each.heading, arrival);
  const [first, ...others] = attempts;
  if (first === undefined) return [start, end];
  const best = others.reduce((one, each) => (totalOf(each) < totalOf(one) ? each : one), first);
  return cornersOf([...best.points, end]);
}

/** Halfway along between the ends and the places on the line. */
export function middlesBetween(line: readonly Point[], places: readonly Point[]): Point[] {
  const pieces = pairsOf(line);
  const stops = [0];
  let index = 0;
  let passed = 0;
  for (const place of places) {
    for (; index < pieces.length - 1; index += 1) {
      const [from, to] = pieces[index] ?? [place, place];
      if (distanceToSegment(place, from, to) < ON_THE_LINE) break;
      passed += distanceBetween(from, to);
    }
    stops.push(passed + distanceBetween(pieces[index]?.[0] ?? place, place));
  }
  stops.push(pieces.reduce((sum, [from, to]) => sum + distanceBetween(from, to), 0));
  return pairsOfNumbers(stops).map(([from, to]) => alongLine(pieces, (from + to) / 2));
}

function pairsOfNumbers(values: readonly number[]): (readonly [number, number])[] {
  return values.slice(1).map((value, index) => [values[index] ?? value, value] as const);
}

function alongLine(pieces: readonly (readonly [Point, Point])[], distance: number): Point {
  let rest = distance;
  for (const [from, to] of pieces) {
    const length = distanceBetween(from, to);
    if (rest <= length) return between(from, to, length === 0 ? 0 : rest / length);
    rest -= length;
  }
  return pieces.at(-1)?.[1] ?? { x: 0, y: 0 };
}

function stubOf(point: Point, side: Side | null, tip: number | undefined): Point {
  return side === null ? point : moveOut(point, side, roomFor(tip));
}

/** Of those that arrive in the same direction only the best one goes on. */
function bestOf(attempts: readonly Attempt[]): Attempt[] {
  const best = new Map<number | null, Attempt>();
  for (const attempt of attempts) {
    const known = best.get(attempt.heading);
    if (known === undefined || attempt.cost < known.cost) best.set(attempt.heading, attempt);
  }
  return [...best.values()];
}

/** Around either corner. */
function ledTo({ heading, cost, points }: Attempt, to: Point): Attempt[] {
  const from = points.at(-1) ?? to;
  if (from.x === to.x && from.y === to.y) return [{ heading, cost, points }];
  const corners = [
    { x: to.x, y: from.y },
    { x: from.x, y: to.y },
  ];
  return corners.map((corner) => {
    let own = { heading, cost: cost + (points.length > 2 ? TURN_IN_POINT : 0) };
    for (const [a, b] of pairsOf([from, corner, to])) {
      const next = headingOf(a, b);
      if (next !== null) own = { heading: next, cost: own.cost + costOf(own.heading, next) };
    }
    return { ...own, points: [...points, corner, to] };
  });
}

function costOf(before: number | null, after: number | null): number {
  if (before === null || after === null || before === after) return 0;
  return after === opposite(before) ? REVERSAL : TURN;
}

function headingOf(from: Point, to: Point): number | null {
  if (from.x !== to.x) return sides.indexOf(to.x > from.x ? 'right' : 'left');
  if (from.y !== to.y) return sides.indexOf(to.y > from.y ? 'bottom' : 'top');
  return null;
}

/** Leaves out points on the way straight ahead, but none where the line turns back. */
function cornersOf(points: readonly Point[]): Point[] {
  const corners: Point[] = [];
  for (const point of points) {
    const [last, before] = [corners.at(-1), corners.at(-2)];
    if (last !== undefined && headingOf(last, point) === null) continue;
    if (last !== undefined && before !== undefined && isAhead(before, last, point)) corners.pop();
    corners.push(point);
  }
  return corners;
}

function isAhead(before: Point, last: Point, point: Point): boolean {
  return headingOf(before, last) === headingOf(last, point);
}
