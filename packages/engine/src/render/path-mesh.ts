import type { Point } from '@zukumi/model';
import type { Outline, PathCommand } from '../kinds/draw-item.ts';
import { range } from '../range.ts';

/**
 * One piece of a drawn path, small enough for a single rectangle on the graphics card. Pieces of one
 * area meet without overlapping, so nothing shows twice when an object is translucent. All numbers
 * are in board units, only smooth edges depend on the zoom.
 */
export interface MeshPiece {
  /**
   * `triangle`: inside of an area, three points, nothing but the fill.
   *
   * `rim`: one edge of an area, from `a` to `b` with the area on its right. The third and fourth
   * point lie further inside, where the triangles begin. Outwards it has to be widened by half of
   * the line and room for a smooth edge.
   *
   * `line`: one edge of a line without an area, from `a` to `b`. The third and fourth pair are
   * directions at both ends, to be scaled by half of the drawn width: added on the left of the line
   * and subtracted on its right. Zero stands for a round end.
   */
  readonly form: 'triangle' | 'rim' | 'line';
  /** Four pairs of coordinates. */
  readonly numbers: readonly [number, number, number, number, number, number, number, number];
  readonly width: number;
  /** Length of a dash with its gap, negative for dots, 0 for a line without gaps. */
  readonly period: number;
  /** Periods before the edge begins, from 0 to 1. A dash is centred on one half. */
  readonly phase: number;
}

export interface MeshOptions {
  readonly isFilled: boolean;
  readonly stroke: Pick<Outline, 'width' | 'style'> | null;
  /** How far a curve may deviate. A quarter of a device pixel still looks round. */
  readonly tolerance: number;
}

/** Points without repetition. A closed contour does not name its first point again. */
interface Contour {
  readonly points: readonly Point[];
  readonly isClosed: boolean;
}

/** One corner of a contour. */
interface Corner {
  readonly at: Point;
  /** Points to the left of the path. Its share across each edge is 1. Zero at a round end. */
  readonly out: Point;
  /** How much a parallel line at distance 1 on the right is shorter on both edges. */
  readonly loss: number;
}

/** Turns sharper than this get two round ends, their tip would lie too far away. */
const SHARPEST_TURN = 0.02;
/** Share of the largest possible distance between an outline and the triangles within. */
const INSET_SHARE = 0.9;
/** Lengths of a dash and of a dot with their gaps, in widths of the line. */
const DASH_LENGTH = 6;
const DOT_LENGTH = 2.5;
const LEAST_DASH_WIDTH = 2;
/** Precise enough for measuring lengths. */
const FINE_TOLERANCE = 0.1;

/** Cuts a path into pieces. Every closed part of a filled path is an area of its own. */
export function pathMesh(path: readonly PathCommand[], options: MeshOptions): MeshPiece[] {
  return contoursOf(path, options.tolerance).flatMap((contour) =>
    options.isFilled && contour.isClosed
      ? areaPieces(contour, options.stroke)
      : linePieces(contour, options.stroke),
  );
}

function areaPieces(contour: Contour, stroke: MeshOptions['stroke']): MeshPiece[] {
  const points = isClockwise(contour.points) ? contour.points : contour.points.toReversed();
  const corners = cornersOf({ points, isClosed: true });
  const inset = largestInset(corners) * INSET_SHARE;
  const inner = corners.map(({ at, out }) => ({
    x: at.x - out.x * inset,
    y: at.y - out.y * inset,
  }));
  const triangles = trianglesIn(inner).map(([a, b, c]): MeshPiece => ({
    form: 'triangle',
    numbers: [a.x, a.y, b.x, b.y, c.x, c.y, c.x, c.y],
    width: 0,
    period: 0,
    phase: 0,
  }));
  // Where a wide line does not fit into the rim, it lies on top as a line of its own.
  const isWide = stroke !== null && stroke.width / 2 > inset;
  const dashes = dashesOf(points, true, isWide ? null : stroke);
  const rim = corners.map(({ at }, index): MeshPiece => {
    const next = (index + 1) % corners.length;
    const [b = at, c = at, d = at] = [corners[next]?.at, inner[index], inner[next]];
    return {
      form: 'rim',
      numbers: [at.x, at.y, b.x, b.y, c.x, c.y, d.x, d.y],
      ...dashes(index),
    };
  });
  return [...triangles, ...rim, ...(isWide ? linePieces({ points, isClosed: true }, stroke) : [])];
}

function linePieces({ points, isClosed }: Contour, stroke: MeshOptions['stroke']): MeshPiece[] {
  if (stroke === null) return [];
  const corners = cornersOf({ points, isClosed });
  const dashes = dashesOf(points, isClosed, stroke);
  return pairsOf(corners, isClosed).map(([a, b], index) => ({
    form: 'line',
    numbers: [a.at.x, a.at.y, b.at.x, b.at.y, a.out.x, a.out.y, b.out.x, b.out.y],
    ...dashes(index),
  }));
}

/** Whole dashes along the contour. An open line begins and ends in the middle of one. */
function dashesOf(
  points: readonly Point[],
  isClosed: boolean,
  stroke: MeshOptions['stroke'],
): (edge: number) => Pick<MeshPiece, 'width' | 'period' | 'phase'> {
  const { width, style } = stroke ?? { width: 0, style: 'solid' };
  if (style === 'solid') return () => ({ width, period: 0, phase: 0 });
  const starts = [0];
  for (const [a, b] of pairsOf(points, isClosed)) {
    starts.push((starts.at(-1) ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const period = periodAlong(starts.at(-1) ?? 0, width, style);
  return (edge) => ({
    width,
    period: style === 'dashed' ? period : -period,
    phase: ((starts[edge] ?? 0) / period + (isClosed ? 0 : 0.5)) % 1,
  });
}

function periodAlong(length: number, width: number, style: 'dashed' | 'dotted'): number {
  const wanted =
    Math.max(width, LEAST_DASH_WIDTH) * (style === 'dashed' ? DASH_LENGTH : DOT_LENGTH);
  return length / Math.max(1, Math.round(length / wanted));
}

/** Length of a dash or dot with its gap, for the first part of a path. */
export function dashPeriod(
  path: readonly PathCommand[],
  width: number,
  style: 'dashed' | 'dotted',
): number {
  const [contour] = contoursOf(path, FINE_TOLERANCE);
  if (contour === undefined) return 0;
  const length = pairsOf(contour.points, contour.isClosed).reduce(
    (sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y),
    0,
  );
  return periodAlong(length, width, style);
}

function cornersOf({ points, isClosed }: Contour): Corner[] {
  return points.map((at, index) => {
    const isEnd = !isClosed && (index === 0 || index === points.length - 1);
    const before = points.at(index - 1) ?? at;
    const after = points[(index + 1) % points.length] ?? at;
    const [incoming, outgoing] = [directionOf(before, at), directionOf(at, after)];
    const along = 1 + incoming.x * outgoing.x + incoming.y * outgoing.y;
    if (isEnd || along < SHARPEST_TURN) return { at, out: { x: 0, y: 0 }, loss: 0 };
    return {
      at,
      out: { x: (incoming.y + outgoing.y) / along, y: -(incoming.x + outgoing.x) / along },
      loss: (incoming.x * outgoing.y - incoming.y * outgoing.x) / along,
    };
  });
}

/** Distance at which a parallel line within the area would first touch itself or lose an edge. */
function largestInset(corners: readonly Corner[]): number {
  const edges = pairsOf(corners, true);
  const whereEdgesVanish = edges
    .filter(([a, b]) => a.loss + b.loss > 0)
    .map(([a, b]) => Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y) / (a.loss + b.loss));
  const whereCornersMeetEdges = corners
    .filter(({ loss }) => loss < 0)
    .flatMap((corner) =>
      edges
        .filter(([a, b]) => a !== corner && b !== corner)
        .map(
          ([a, b]) =>
            distanceToEdge(corner.at, a.at, b.at) / (1 + Math.hypot(corner.out.x, corner.out.y)),
        ),
    );
  return Math.min(...whereEdgesVanish, ...whereCornersMeetEdges);
}

/** Cuts off one corner after the other. The points run clockwise and the area has no holes. */
function trianglesIn(points: readonly Point[]): (readonly [Point, Point, Point])[] {
  const triangles: (readonly [Point, Point, Point])[] = [];
  const rest = [...points];
  while (rest.length >= 3) {
    const ear = range(rest.length).find((at) => isEar(rest, at));
    const index = ear ?? 0;
    const [a, b, c] = neighboursAt(rest, index);
    if (a !== undefined && b !== undefined && c !== undefined) triangles.push([a, b, c]);
    rest.splice(index, 1);
  }
  return triangles;
}

function isEar(points: readonly Point[], index: number): boolean {
  const [a, b, c] = neighboursAt(points, index);
  if (a === undefined || b === undefined || c === undefined || sideOf(a, b, c) <= 0) return false;
  return !points.some(
    (point) =>
      point !== a &&
      point !== b &&
      point !== c &&
      sideOf(a, b, point) >= 0 &&
      sideOf(b, c, point) >= 0 &&
      sideOf(c, a, point) >= 0,
  );
}

function neighboursAt(points: readonly Point[], index: number): (Point | undefined)[] {
  return [points.at(index - 1), points[index], points[(index + 1) % points.length]];
}

/** Positive if the point lies to the right of the way from `a` to `b`. */
function sideOf(a: Point, b: Point, point: Point): number {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
}

function isClockwise(points: readonly Point[]): boolean {
  return pairsOf(points, true).reduce((sum, [a, b]) => sum + a.x * b.y - b.x * a.y, 0) > 0;
}

function contoursOf(path: readonly PathCommand[], tolerance: number): Contour[] {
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

function pairsOf<T>(items: readonly T[], isClosed: boolean): (readonly [T, T])[] {
  const [first] = items;
  const followers = isClosed && first !== undefined ? [...items.slice(1), first] : items.slice(1);
  return followers.flatMap((follower, index) => {
    const item = items[index];
    return item === undefined ? [] : [[item, follower] as const];
  });
}

function directionOf(from: Point, to: Point): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return length === 0
    ? { x: 0, y: 0 }
    : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

function distanceToEdge(point: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const share = ((point.x - a.x) * x + (point.y - a.y) * y) / (x ** 2 + y ** 2);
  const nearest = Math.min(1, Math.max(0, share));
  return Math.hypot(a.x + x * nearest - point.x, a.y + y * nearest - point.y);
}
