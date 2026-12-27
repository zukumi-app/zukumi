import type { Point } from '@zukumi/model';
import { between, distanceBetween, halfWidth, shareAlong, type StrokePoint } from './drawing.ts';

/** The way of an eraser between two reports of the pointer. */
export interface EraserStep {
  readonly from: Point;
  readonly to: Point;
  readonly radius: number;
}

type Range = readonly [from: number, to: number];

/** Distance from a place to the edge of a line, negative on the line. */
export function distanceToStroke(
  points: readonly StrokePoint[],
  width: number,
  place: Point,
): number {
  return Math.min(
    ...edgesOf(points).map(([start, end]) => {
      const nearest = between(start, end, shareAlong(place, start, end));
      return distanceBetween(place, nearest) - halfWidth(width, nearest.pressure);
    }),
  );
}

/**
 * What an eraser leaves of a line. Null if it does not touch it, an empty list if nothing remains.
 * Pieces shorter than the line is wide disappear as well.
 */
export function eraseFrom(
  points: readonly StrokePoint[],
  width: number,
  step: EraserStep,
): StrokePoint[][] | null {
  const pieces: StrokePoint[][] = [[]];
  let isTouched = false;
  for (const [start, end] of edgesOf(points)) {
    const wider = Math.max(start.pressure, end.pressure);
    const erased = coveredRange(start, end, step, step.radius + halfWidth(width, wider));
    if (erased === null) {
      addTo(pieces, start, end);
      continue;
    }
    isTouched = true;
    const [from, to] = erased;
    if (from > 0) addTo(pieces, start, between(start, end, from));
    pieces.push([]);
    if (to < 1) addTo(pieces, between(start, end, to), end);
  }
  return isTouched ? pieces.filter((piece) => lengthOf(piece) >= width) : null;
}

/** The pieces of a line. A single dot counts as one without length. */
function edgesOf(points: readonly StrokePoint[]): (readonly [StrokePoint, StrokePoint])[] {
  const [first] = points;
  if (first !== undefined && points.length === 1) return [[first, first]];
  return points.slice(1).map((point, index) => [points[index] ?? point, point] as const);
}

function addTo(pieces: StrokePoint[][], start: StrokePoint, end: StrokePoint): void {
  const piece = pieces.at(-1);
  if (piece === undefined) return;
  if (piece.length === 0) piece.push(start);
  piece.push(end);
}

function lengthOf(points: readonly StrokePoint[]): number {
  return points.length < 2
    ? 0
    : edgesOf(points).reduce((sum, [start, end]) => sum + distanceBetween(start, end), 0);
}

/**
 * The part of an edge closer to the way of the eraser than the reach. That area consists of a circle
 * at both ends and the rectangle between them. It is convex, so the parts found in each of the three
 * always belong together.
 */
function coveredRange(start: Point, end: Point, step: EraserStep, reach: number): Range | null {
  const found = [
    rangeInCircle(start, end, step.from, reach),
    rangeInCircle(start, end, step.to, reach),
    rangeInStrip(start, end, step, reach),
  ].filter((range) => range !== null);
  if (found.length === 0) return null;
  return [Math.min(...found.map(([from]) => from)), Math.max(...found.map(([, to]) => to))];
}

function rangeInCircle(start: Point, end: Point, center: Point, radius: number): Range | null {
  const [x, y] = [end.x - start.x, end.y - start.y];
  const [fromX, fromY] = [start.x - center.x, start.y - center.y];
  const squared = x ** 2 + y ** 2;
  const rest = fromX ** 2 + fromY ** 2 - radius ** 2;
  if (squared === 0) return rest <= 0 ? [0, 1] : null;
  const half = (fromX * x + fromY * y) / squared;
  const root = half ** 2 - rest / squared;
  if (root < 0) return null;
  return withinEdge(-half - Math.sqrt(root), -half + Math.sqrt(root));
}

function rangeInStrip(
  start: Point,
  end: Point,
  { from, to }: EraserStep,
  reach: number,
): Range | null {
  const length = distanceBetween(from, to);
  if (length === 0) return null;
  const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const placeOf = (point: Point): Point => {
    const [x, y] = [point.x - from.x, point.y - from.y];
    return { x: x * along.x + y * along.y, y: y * along.x - x * along.y };
  };
  const [first, second] = [placeOf(start), placeOf(end)];
  const inLength = rangeBetween(first.x, second.x, 0, length);
  const inWidth = rangeBetween(first.y, second.y, -reach, reach);
  if (inLength === null || inWidth === null) return null;
  return withinEdge(Math.max(inLength[0], inWidth[0]), Math.min(inLength[1], inWidth[1]));
}

/** Where a value that changes evenly from start to end lies between two limits. */
function rangeBetween(start: number, end: number, least: number, most: number): Range | null {
  if (start === end) return start >= least && start <= most ? [0, 1] : null;
  const [a, b] = [(least - start) / (end - start), (most - start) / (end - start)];
  return [Math.min(a, b), Math.max(a, b)];
}

function withinEdge(from: number, to: number): Range | null {
  const [first, last] = [Math.max(0, from), Math.min(1, to)];
  return first <= last ? [first, last] : null;
}
