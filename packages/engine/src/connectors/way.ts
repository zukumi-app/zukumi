import type { PathCommand, Point } from '@zukumi/model';
import { range } from '../range.ts';

/** A way as people see it: by the distance from its beginning. */
export interface Course {
  readonly length: number;
  /** Its pieces without curves. */
  readonly straights: readonly Straight[];
  at: (distance: number) => Point;
  /** The part between two distances, with its curves unchanged. */
  between: (from: number, to: number) => PathCommand[];
}

/** A piece of a way that leads straight from one point to another. */
export interface Straight {
  readonly from: Point;
  readonly to: Point;
  /** Distance from the beginning of the way. */
  readonly start: number;
  readonly length: number;
}

/** Start, control points and end: two points for a line, four for a curve. */
type Piece = readonly Point[];

interface MeasuredPiece {
  readonly points: Piece;
  readonly start: number;
  readonly length: number;
  /** Shares of the curve against the length up to there. */
  readonly shareAt: (distance: number) => number;
}

const NOWHERE: Point = { x: 0, y: 0 };
/** Steps in which the length of a curve is measured. */
const CURVE_STEPS = 48;

/** Measures an open way of lines and curves. */
export function courseOf(way: readonly PathCommand[]): Course {
  const pieces: MeasuredPiece[] = [];
  let length = 0;
  for (const points of piecesOf(way)) {
    const piece = measured(points, length);
    pieces.push(piece);
    length += piece.length;
  }
  const pieceAt = (distance: number): MeasuredPiece | undefined =>
    pieces.findLast(({ start }) => start <= distance) ?? pieces[0];

  return {
    length,
    straights: pieces.flatMap(({ points: [from, to, ...others], start, length: own }) =>
      from === undefined || to === undefined || others.length > 0
        ? []
        : { from, to, start, length: own },
    ),
    at(distance) {
      const piece = pieceAt(distance);
      if (piece === undefined) return NOWHERE;
      return pointOf(piece.points, piece.shareAt(distance - piece.start));
    },
    between(from, to) {
      const parts = pieces
        .filter(({ start, length: own }) => own > 0 && start < to && start + own > from)
        .map(({ points, start, shareAt }) =>
          cut(points, shareAt(from - start), shareAt(to - start)),
        );
      const [first] = parts;
      if (first === undefined) return [];
      const { x, y } = first[0] ?? NOWHERE;
      return [['M', x, y], ...parts.map(commandOf)];
    },
  };
}

function piecesOf(way: readonly PathCommand[]): Piece[] {
  const pieces: Piece[] = [];
  let last = NOWHERE;
  for (const command of way) {
    if (command[0] === 'Z') continue;
    const [, ...numbers] = command;
    const points = range(numbers.length / 2).map((index) => ({
      x: numbers[2 * index] ?? 0,
      y: numbers[2 * index + 1] ?? 0,
    }));
    if (command[0] !== 'M') pieces.push([last, ...points]);
    last = points.at(-1) ?? last;
  }
  return pieces;
}

function measured(points: Piece, start: number): MeasuredPiece {
  if (points.length === 2) {
    const length = distanceBetween(points[0], points[1]);
    return { points, start, length, shareAt: (distance) => shareOf(distance, length) };
  }
  const lengths = [0];
  let last = points[0];
  for (let step = 1; step <= CURVE_STEPS; step += 1) {
    const point = pointOf(points, step / CURVE_STEPS);
    lengths.push((lengths.at(-1) ?? 0) + distanceBetween(last, point));
    last = point;
  }
  const length = lengths.at(-1) ?? 0;
  return {
    points,
    start,
    length,
    shareAt: (distance) => {
      if (distance <= 0) return 0;
      const step = lengths.findIndex((reached) => reached >= distance);
      if (step === -1) return 1;
      const [before, after] = [lengths[step - 1] ?? 0, lengths[step] ?? 0];
      return (step - 1 + shareOf(distance - before, after - before)) / CURVE_STEPS;
    },
  };
}

function shareOf(distance: number, length: number): number {
  return length === 0 ? 0 : Math.min(1, Math.max(0, distance / length));
}

/** Shares of the way between neighbouring points, repeated until one is left (de Casteljau). */
function pointOf(points: Piece, share: number): Point {
  let rest = points;
  while (rest.length > 1) rest = towardsNext(rest, share);
  return rest[0] ?? NOWHERE;
}

function towardsNext(points: Piece, share: number): Point[] {
  return points.slice(1).map((point, index) => {
    const before = points[index] ?? point;
    return {
      x: before.x + (point.x - before.x) * share,
      y: before.y + (point.y - before.y) * share,
    };
  });
}

/** The part of a line or curve between two shares, of the same kind. */
function cut(points: Piece, from: number, to: number): Piece {
  const upTo = firstPart(points, to);
  if (from <= 0) return upTo;
  return firstPart(upTo.toReversed(), 1 - from / to).toReversed();
}

function firstPart(points: Piece, share: number): Piece {
  if (share >= 1) return points;
  const part: Point[] = [];
  let rest = points;
  while (rest.length > 0) {
    part.push(rest[0] ?? NOWHERE);
    rest = towardsNext(rest, share);
  }
  return part;
}

function commandOf(points: Piece): PathCommand {
  const [, first = NOWHERE, second, third] = points;
  if (second === undefined) return ['L', first.x, first.y];
  if (third === undefined) return ['Q', first.x, first.y, second.x, second.y];
  return ['C', first.x, first.y, second.x, second.y, third.x, third.y];
}

function distanceBetween(a: Point = NOWHERE, b: Point = NOWHERE): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
