import type { PathCommand, Point } from '@zukumi/model';
import { contoursOf, directionOf, pairsOf, type Contour } from '../contours.ts';
import { doubleDistance } from './line-styles.ts';

/** How far the straight pieces of a curve may lie beside it. */
export const TOLERANCE = 0.05;
/** A corner pointing further out, in distances between the lines, is cut off. */
const LONGEST_CORNER = 2;

/**
 * Both lines of a double one. The second around an area lies within it, so that the object stays as
 * large as it is. Both lie beside the middle of an open one.
 */
export function doubleLines(path: readonly PathCommand[], width: number): PathCommand[][] {
  const distance = doubleDistance(width);
  const parts = partsOf(path);
  return [
    parts.flatMap((part) => (isClosed(part) ? part : pathBeside(part, -distance / 2))),
    parts.flatMap((part) => pathBeside(part, isClosed(part) ? distance : distance / 2)),
  ];
}

function isClosed(part: readonly PathCommand[]): boolean {
  return part.at(-1)?.[0] === 'Z';
}

function partsOf(path: readonly PathCommand[]): PathCommand[][] {
  const parts: PathCommand[][] = [];
  for (const command of path) {
    if (command[0] === 'M') parts.push([]);
    parts.at(-1)?.push(command);
  }
  return parts;
}

export function pathThrough([first, ...others]: readonly Point[], isRound: boolean): PathCommand[] {
  if (first === undefined || others.length === 0) return [];
  return [
    ['M', first.x, first.y],
    ...others.map(({ x, y }) => ['L', x, y] as const),
    ...(isRound ? [['Z'] as const] : []),
  ];
}

/** The same way at a distance to its right, which is within an area that runs clockwise. */
export function pathBeside(path: readonly PathCommand[], distance: number): PathCommand[] {
  return contoursOf(path, TOLERANCE).flatMap((contour) =>
    pathThrough(pointsBeside(contour, distance), contour.isClosed),
  );
}

/** One straight piece, moved to its place. */
interface Edge {
  readonly from: Point;
  readonly to: Point;
  readonly along: Point;
}

function pointsBeside({ points, isClosed: isRound }: Contour, distance: number): Point[] {
  let edges = pairsOf(points, isRound).map(([a, b]): Edge => {
    const along = directionOf(a, b);
    const [x, y] = [-along.y * distance, along.x * distance];
    return { from: { x: a.x + x, y: a.y + y }, to: { x: b.x + x, y: b.y + y }, along };
  });
  // In a bend tighter than the distance, pieces would run backwards.
  for (;;) {
    if (edges.length < (isRound ? 3 : 1)) return [];
    const corners = cornersBetween(edges, isRound, distance);
    const forwards = edges.filter(({ along }, index) => {
      const [start, end] = [corners[index]?.at(-1), corners[(index + 1) % corners.length]?.[0]];
      if (start === undefined || end === undefined) return true;
      return (end.x - start.x) * along.x + (end.y - start.y) * along.y > 1e-6;
    });
    if (forwards.length === edges.length) return corners.flat();
    edges = forwards;
  }
}

/** Before every piece, and behind the last one of an open way. */
function cornersBetween(edges: readonly Edge[], isRound: boolean, distance: number): Point[][] {
  const [first, last] = [edges[0], edges.at(-1)];
  if (first === undefined || last === undefined) return [];
  const between = pairsOf(edges, isRound).map(([a, b]) => cornerOf(a, b, distance));
  if (!isRound) return [[first.from], ...between, [last.to]];
  return [...between.slice(-1), ...between.slice(0, -1)];
}

/** Where two pieces meet, or both ends if they do not or if the corner would point too far out. */
function cornerOf(a: Edge, b: Edge, distance: number): Point[] {
  const turn = a.along.x * b.along.y - a.along.y * b.along.x;
  const cosine = a.along.x * b.along.x + a.along.y * b.along.y;
  const isPointed = turn * distance < 0 && 2 / (1 + cosine) > LONGEST_CORNER ** 2;
  const isStraight = Math.abs(turn) < 1e-6;
  if (isStraight && Math.hypot(b.from.x - a.to.x, b.from.y - a.to.y) < 1e-6) return [a.to];
  if (isStraight || isPointed) return [a.to, b.from];
  const way = ((b.from.x - a.from.x) * b.along.y - (b.from.y - a.from.y) * b.along.x) / turn;
  return [{ x: a.from.x + a.along.x * way, y: a.from.y + a.along.y * way }];
}
