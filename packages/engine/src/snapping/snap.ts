import type { Point, Rect } from '@zukumi/model';
import { moved } from '../geometry.ts';

/** How close an edge has to come, in pixels of the screen. */
export const snapPixels = { soft: 5, strong: 12 } as const;

type Axis = 'x' | 'y';

/**
 * A `line` runs through equal edges or middles, `at` is its place on the axis. A `gap` is one of
 * several equal distances along the axis, `at` is its place across.
 */
export interface Guide {
  readonly type: 'line' | 'gap';
  readonly axis: Axis;
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

export interface Snap {
  /** How far to move the rectangle so that it snaps, 0 on an axis without a match. */
  readonly by: Point;
  readonly guides: readonly Guide[];
}

/** A rectangle seen along one axis. */
interface Span {
  readonly start: number;
  readonly end: number;
  readonly acrossStart: number;
  readonly acrossEnd: number;
}

type Pair = readonly [Span, Span];

interface LineMatch {
  readonly by: number;
  readonly at: number;
}

/** What a person drags to change a size: 1 for right or bottom, -1 for left or top, 0 for neither. */
export interface DraggedEdges {
  readonly x: -1 | 0 | 1;
  readonly y: -1 | 0 | 1;
}

/** Equal places may differ in the last digits. */
const TOLERANCE = 0.001;

/**
 * Finds the nearest place where a moving rectangle lines up with its neighbours, separately for each
 * axis. The reach is in units of the board.
 */
export function snap(moving: Rect, neighbours: readonly Rect[], reach: number): Snap {
  const x = along('x', moving, neighbours, reach);
  const y = along('y', moving, neighbours, reach);
  const by = { x: x.by, y: y.by };
  const placed = moved(moving, by);
  return { by, guides: [...x.guidesFor(placed), ...y.guidesFor(placed)] };
}

/**
 * The same for a rectangle that changes its size: only the dragged edges line up. If the ratio of
 * the sides is fixed, the nearer axis decides, and the corner moves along its diagonal.
 */
export function snapEdges(
  rect: Rect,
  dragged: DraggedEdges,
  neighbours: readonly Rect[],
  { reach, keepsRatio }: { readonly reach: number; readonly keepsRatio: boolean },
): Snap {
  const distanceOn = (axis: Axis): number | null => {
    if (dragged[axis] === 0) return null;
    const edge = edgeOf(rect, dragged, axis);
    return nearest(
      neighbours.flatMap((other) => edgeMatches(edge, spanOf(other, axis)).map(({ by }) => by)),
      reach,
    );
  };
  const [x, y] = [distanceOn('x'), distanceOn('y')];
  const isCorner = dragged.x !== 0 && dragged.y !== 0;
  const by = keepsRatio && isCorner ? alongDiagonal(rect, dragged, x, y) : { x: x ?? 0, y: y ?? 0 };
  const placed = {
    x: rect.x + (dragged.x === -1 ? by.x : 0),
    y: rect.y + (dragged.y === -1 ? by.y : 0),
    width: rect.width + dragged.x * by.x,
    height: rect.height + dragged.y * by.y,
  };
  const guides = (['x', 'y'] as const).flatMap((axis) => {
    if (dragged[axis] === 0) return [];
    const edge = edgeOf(placed, dragged, axis);
    const spans = neighbours.map((other) => spanOf(other, axis));
    return lineGuides(axis, spanOf(placed, axis), spans, (span) => edgeMatches(edge, span));
  });
  return { by, guides };
}

function alongDiagonal(
  { width, height }: Rect,
  dragged: DraggedEdges,
  x: number | null,
  y: number | null,
): Point {
  const slope = (dragged.x * dragged.y * height) / width;
  if (x !== null && (y === null || Math.abs(x) <= Math.abs(y))) return { x, y: x * slope };
  return y === null ? { x: 0, y: 0 } : { x: y / slope, y };
}

function edgeOf(rect: Rect, dragged: DraggedEdges, axis: Axis): number {
  const { start, end } = spanOf(rect, axis);
  return dragged[axis] === 1 ? end : start;
}

function edgeMatches(edge: number, { start, end }: Span): LineMatch[] {
  return [start, end].map((at) => ({ by: at - edge, at }));
}

/** Null if nothing is in reach. */
function nearest(distances: readonly number[], reach: number): number | null {
  const inReach = distances.filter((by) => Math.abs(by) <= reach);
  return inReach.length === 0
    ? null
    : inReach.reduce((least, by) => (Math.abs(by) < Math.abs(least) ? by : least));
}

function along(
  axis: Axis,
  moving: Rect,
  neighbours: readonly Rect[],
  reach: number,
): { by: number; guidesFor: (placed: Rect) => Guide[] } {
  const own = spanOf(moving, axis);
  const spans = neighbours.map((neighbour) => spanOf(neighbour, axis));
  const inRow = spans
    .filter((span) => span.acrossStart < own.acrossEnd && span.acrossEnd > own.acrossStart)
    .sort((a, b) => a.start - b.start);
  const pairs = pairsWithGap(inRow);
  const distances = [
    ...spans.flatMap((span) => lineMatches(own, span).map(({ by }) => by)),
    ...pairs.flatMap((pair) => gapMatches(own, pair).map(({ by }) => by)),
  ];
  return {
    by: nearest(distances, reach) ?? 0,
    guidesFor(placed) {
      const place = spanOf(placed, axis);
      const lines = lineGuides(axis, place, spans, (span) => lineMatches(place, span));
      return [...lines, ...gapGuides(axis, place, pairs)];
    },
  };
}

/** Edges meet edges, middles meet middles. */
function lineMatches(own: Span, other: Span): LineMatch[] {
  return [
    { by: other.start - own.start, at: other.start },
    { by: other.start - own.end, at: other.start },
    { by: other.end - own.start, at: other.end },
    { by: other.end - own.end, at: other.end },
    { by: middleOf(other) - middleOf(own), at: middleOf(other) },
  ];
}

/** Places behind, before and between two neighbours, with the pairs that are equally far apart. */
function gapMatches(own: Span, [first, second]: Pair): { by: number; equal: readonly Pair[] }[] {
  const gap = second.start - first.end;
  const matches = [
    {
      by: second.end + gap - own.start,
      equal: [
        [first, second],
        [second, own],
      ] as const,
    },
    {
      by: first.start - gap - own.end,
      equal: [
        [own, first],
        [first, second],
      ] as const,
    },
  ];
  if (gap <= own.end - own.start) return matches;
  const between = (first.end + second.start) / 2 - middleOf(own);
  return [
    ...matches,
    {
      by: between,
      equal: [
        [first, own],
        [own, second],
      ] as const,
    },
  ];
}

/** One line for each place, long enough for all rectangles that touch it. */
function lineGuides(
  axis: Axis,
  place: Span,
  spans: readonly Span[],
  matchesWith: (span: Span) => LineMatch[],
): Guide[] {
  const guides: Guide[] = [];
  for (const span of spans) {
    for (const { by, at } of matchesWith(span)) {
      if (Math.abs(by) > TOLERANCE) continue;
      const index = guides.findIndex((guide) => Math.abs(guide.at - at) <= TOLERANCE);
      const { from, to } = guides[index] ?? { from: place.acrossStart, to: place.acrossEnd };
      guides.splice(index === -1 ? guides.length : index, 1, {
        type: 'line',
        axis,
        at,
        from: Math.min(from, span.acrossStart),
        to: Math.max(to, span.acrossEnd),
      });
    }
  }
  return guides;
}

function gapGuides(axis: Axis, place: Span, pairs: readonly Pair[]): Guide[] {
  const equal = pairs.flatMap((pair) =>
    gapMatches(place, pair).flatMap((match) =>
      Math.abs(match.by) <= TOLERANCE ? match.equal : [],
    ),
  );
  const guides = equal.map(([first, second]): Guide => ({
    type: 'gap',
    axis,
    at:
      (Math.max(first.acrossStart, second.acrossStart) +
        Math.min(first.acrossEnd, second.acrossEnd)) /
      2,
    from: first.end,
    to: second.start,
  }));
  // The same distance can belong to two matches.
  return [...new Map(guides.map((guide) => [guide.from, guide])).values()];
}

function pairsWithGap(inOrder: readonly Span[]): Pair[] {
  return inOrder.slice(1).flatMap((span, index) => {
    const before = inOrder[index];
    return before !== undefined && before.end < span.start ? [[before, span] as const] : [];
  });
}

function spanOf({ x, y, width, height }: Rect, axis: Axis): Span {
  return axis === 'x'
    ? { start: x, end: x + width, acrossStart: y, acrossEnd: y + height }
    : { start: y, end: y + height, acrossStart: x, acrossEnd: x + width };
}

function middleOf({ start, end }: Span): number {
  return (start + end) / 2;
}
