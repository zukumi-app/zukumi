import type { Point } from '@zukumi/model';
import { contoursOf, directionOf, isClockwise, pairsOf, type Contour } from '../contours.ts';
import { type DashedStyle, patternNumber, periodLength } from '../dash-patterns.ts';
import type { Outline, PathCommand } from '../kinds/draw-item.ts';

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
  /** Which dashes the line has, 0 for none. */
  readonly pattern: number;
  /** Length after which they repeat, 0 for a line without gaps. */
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
    pattern: 0,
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
): (edge: number) => Pick<MeshPiece, 'width' | 'pattern' | 'period' | 'phase'> {
  const { width, style } = stroke ?? { width: 0, style: 'solid' };
  if (style === 'solid') return () => ({ width, pattern: 0, period: 0, phase: 0 });
  const starts = [0];
  for (const [a, b] of pairsOf(points, isClosed)) {
    starts.push((starts.at(-1) ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const period = periodAlong(starts.at(-1) ?? 0, width, style);
  return (edge) => ({
    width,
    pattern: patternNumber[style],
    period,
    phase: ((starts[edge] ?? 0) / period + (isClosed ? 0 : 0.5)) % 1,
  });
}

function periodAlong(length: number, width: number, style: DashedStyle): number {
  const wanted = Math.max(width, LEAST_DASH_WIDTH) * periodLength[style];
  return length / Math.max(1, Math.round(length / wanted));
}

/** Length after which the dashes repeat, for the first part of a path. */
export function dashPeriod(
  path: readonly PathCommand[],
  width: number,
  style: DashedStyle,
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
  let least = Infinity;
  for (const [a, b] of edges) {
    const loss = a.loss + b.loss;
    if (loss > 0) least = Math.min(least, Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y) / loss);
  }
  for (const corner of corners) {
    if (corner.loss >= 0) continue;
    const reach = 1 + Math.hypot(corner.out.x, corner.out.y);
    least = Math.min(least, Math.sqrt(squareToNearest(corner, edges)) / reach);
  }
  return least;
}

/** Square of the distance from a corner to the closest edge that does not begin or end there. */
function squareToNearest(corner: Corner, edges: readonly (readonly [Corner, Corner])[]): number {
  let least = Infinity;
  for (const [a, b] of edges) {
    if (a === corner || b === corner) continue;
    least = Math.min(least, squareToEdge(corner.at, a.at, b.at));
  }
  return least;
}

/** Cuts off one corner after the other. The points run clockwise and the area has no holes. */
function trianglesIn(points: readonly Point[]): (readonly [Point, Point, Point])[] {
  const triangles: (readonly [Point, Point, Point])[] = [];
  const rest = [...points];
  // What is in the way of a corner stays there until it is cut off or the corner gets a new side.
  const obstacles = new Map<Point, Point>();
  while (rest.length >= 3) {
    const index = Math.max(
      0,
      rest.findIndex((_, at) => isEar(rest, at, obstacles)),
    );
    const [a, b, c] = neighboursAt(rest, index);
    if (a !== undefined && b !== undefined && c !== undefined) triangles.push([a, b, c]);
    rest.splice(index, 1);
    for (const [corner, obstacle] of obstacles) {
      if (corner === a || corner === c || obstacle === b) obstacles.delete(corner);
    }
  }
  return triangles;
}

/** Whether a corner can be cut off. Remembers what is in its way. */
function isEar(points: readonly Point[], index: number, obstacles: Map<Point, Point>): boolean {
  const [a, b, c] = neighboursAt(points, index);
  if (a === undefined || b === undefined || c === undefined || obstacles.has(b)) return false;
  if (sideOf(a, b, c) <= 0) return false;
  const obstacle = points.find(
    (point) => point !== a && point !== b && point !== c && isWithin(point, [a, b, c]),
  );
  if (obstacle !== undefined) obstacles.set(b, obstacle);
  return obstacle === undefined;
}

function isWithin(point: Point, [a, b, c]: readonly [Point, Point, Point]): boolean {
  return sideOf(a, b, point) >= 0 && sideOf(b, c, point) >= 0 && sideOf(c, a, point) >= 0;
}

function neighboursAt(points: readonly Point[], index: number): (Point | undefined)[] {
  return [points.at(index - 1), points[index], points[(index + 1) % points.length]];
}

/** Positive if the point lies to the right of the way from `a` to `b`. */
function sideOf(a: Point, b: Point, point: Point): number {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
}

function squareToEdge(point: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const share = ((point.x - a.x) * x + (point.y - a.y) * y) / (x ** 2 + y ** 2);
  const nearest = Math.min(1, Math.max(0, share));
  return (a.x + x * nearest - point.x) ** 2 + (a.y + y * nearest - point.y) ** 2;
}
