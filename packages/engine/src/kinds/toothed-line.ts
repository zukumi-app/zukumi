import type { PathCommand, Point } from '@zukumi/model';
import { tipLengthOf } from '../connectors/tips.ts';
import { contoursOf, directionOf, pairsOf, type Contour } from '../contours.ts';
import { range } from '../range.ts';
import { toothHeight } from './line-styles.ts';
import { pathThrough, TOLERANCE } from './ornate-lines.ts';

/** Cosine of the angle from which on a turn is a corner and no part of a curve. */
const CORNER = 0.9;
/** Share of the room in a corner that a tooth may take. */
const ROOM = 0.7;
/** Longer lines get longer teeth, not more of them. */
const MOST_TEETH = 120;
/** With fewer on a side of an area, it looks like a dent. The teeth get smaller before that. */
const LEAST_TEETH = 2;
const SMALLEST = 0.5;

/** A piece of a way without corners, and how much of it stays straight at both ends. */
interface Run {
  readonly points: readonly Point[];
  readonly before: number;
  readonly after: number;
}

interface Teeth {
  /** Height of the teeth on both sides of the way, the right one first. */
  readonly sides: readonly [number, number];
  readonly step: number;
  readonly margin: number;
}

/**
 * Even teeth along a way. Around an area they reach inwards, so that it stays as large as it is. They
 * end before every corner, and an open line keeps a straight piece for its tips.
 */
export function toothedLine(path: readonly PathCommand[], width: number): PathCommand[] {
  return contoursOf(path, TOLERANCE).flatMap((contour) => {
    const teeth = teethOf(contour, width);
    const points = runsOf(contour, teeth).flatMap((run, index) =>
      toothed(run, teeth).slice(index === 0 ? 0 : 1),
    );
    return pathThrough(contour.isClosed ? points.slice(0, -1) : points, contour.isClosed);
  });
}

function teethOf(contour: Contour, width: number): Teeth {
  const usual = toothHeight(width);
  const margin = tipLengthOf(width);
  if (!contour.isClosed) return { sides: [usual / 2, usual / 2], step: usual, margin };
  const teethWith = (height: number): Teeth => ({ sides: [height, 0], step: height, margin });
  const shares = runsOf(contour, teethWith(usual)).map(
    ({ points, before, after }) => lengthOf(points) / (before + after + 2 * LEAST_TEETH * usual),
  );
  return teethWith(usual * Math.max(SMALLEST, Math.min(1, ...shares)));
}

function lengthOf(points: readonly Point[]): number {
  return pairsOf(points, false).reduce(
    (length, [a, b]) => length + Math.hypot(b.x - a.x, b.y - a.y),
    0,
  );
}

function runsOf({ points, isClosed }: Contour, teeth: Teeth): Run[] {
  const cornerAt = (index: number): number | null => {
    const [before, at, after] = [-1, 0, 1].map((step) => points.at((index + step) % points.length));
    if (before === undefined || at === undefined || after === undefined) return null;
    return marginIn(directionOf(before, at), directionOf(at, after), teeth);
  };
  const corners = range(points.length).flatMap((index) => {
    const margin = cornerAt(index);
    const isEnd = !isClosed && (index === 0 || index === points.length - 1);
    if (isEnd) return [{ index, margin: teeth.margin }];
    return margin === null ? [] : [{ index, margin }];
  });
  const [first] = corners;
  if (first === undefined)
    return [{ points: [...points, ...points.slice(0, 1)], before: 0, after: 0 }];
  return pairsOf(corners, isClosed).map(([from, to]) => {
    const last = to.index > from.index ? to.index : to.index + points.length;
    return {
      points: range(last - from.index + 1).flatMap(
        (step) => points[(from.index + step) % points.length] ?? [],
      ),
      before: from.margin,
      after: to.margin,
    };
  });
}

/** How far from a corner the teeth may begin without meeting those of the other side. */
function marginIn(before: Point, after: Point, { sides, step }: Teeth): number | null {
  const cosine = before.x * after.x + before.y * after.y;
  if (cosine > CORNER) return null;
  const turnsRight = before.x * after.y > before.y * after.x;
  const height = turnsRight ? sides[0] : sides[1];
  // Of half of the angle between both sides.
  const slope = Math.sqrt(Math.max(0, 1 + cosine) / (1 - cosine));
  return Math.max(0, height / (ROOM * Math.max(slope, 0.1)) - step);
}

function toothed({ points, before, after }: Run, { sides, step }: Teeth): Point[] {
  const pieces: { a: Point; b: Point; start: number; length: number }[] = [];
  let whole = 0;
  for (const [a, b] of pairsOf(points, false)) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    pieces.push({ a, b, start: whole, length });
    whole += length;
  }
  const room = whole - before - after;
  if (room < 2 * step) return [...points];
  const teeth = Math.min(MOST_TEETH, Math.floor(room / (2 * step)));
  const placeAt = (distance: number, beside: number): Point => {
    const piece = pieces.findLast(({ start }) => start <= distance) ?? pieces[0];
    if (piece === undefined) return { x: 0, y: 0 };
    const along = directionOf(piece.a, piece.b);
    const way = distance - piece.start;
    return {
      x: piece.a.x + along.x * way - along.y * beside,
      y: piece.a.y + along.y * way + along.x * beside,
    };
  };
  const starts = pieces.map(({ a, start }) => ({ point: a, start }));
  const peaks = range(2 * teeth - 1).map((index) =>
    placeAt(before + ((index + 1) * room) / (2 * teeth), index % 2 === 0 ? sides[0] : -sides[1]),
  );
  return [
    ...starts.filter(({ start }) => start < before || start === 0).map(({ point }) => point),
    ...(before > 0 ? [placeAt(before, 0)] : []),
    ...peaks,
    ...(after > 0 ? [placeAt(whole - after, 0)] : []),
    ...starts.filter(({ start }) => start > whole - after).map(({ point }) => point),
    ...points.slice(-1),
  ];
}
