import { type FrameEdge, type FrameSide, frameSides, type Point } from '@zukumi/model';
import { grow, type Size } from '../geometry.ts';
import { range } from '../range.ts';
import type { PathCommand } from './draw-item.ts';
import { type CornerRadii, sheetPath } from './paths.ts';

export interface FrameForm extends Size {
  readonly radius: number;
  /** Only the corners at this side are round then. */
  readonly roundAt: FrameSide | 'all';
  readonly edges: Readonly<Record<FrameSide, FrameEdge>>;
}

/** How far a rough edge reaches into the frame, and how long one wave or one tear is. */
const DEPTH = 9;
const WAVE = 27;
const TEAR = 8.6;
const TOOTH = 20;
/** Sums of lengths are not exact. */
const ROUNDING = 0.001;
/** Frames larger than this get larger waves, not more of them. */
const FULL_PATTERN = 4_000;
/** A pattern never takes more than this share of the shorter side. */
const DEEPEST = 1 / 8;
/** Rough sides would cross in a sharper corner. In relation to their depth. */
const LEAST_RADIUS = 1.1;
/** Length of the handles that turn a curve into half a wave, and into an eighth of a circle. */
const WAVE_HANDLE = 0.364;
const ARC_HANDLE = 0.338;
/** The inner part begins below the deepest point, and what lies around it overlaps with it. */
const INNER = 1.15;
const OVERLAP = 1.3;
/** Small areas are cheap to cut into triangles, one with all the waves is not. */
const PIECES_PER_AREA = 8;
const WAVES_PER_AREA = 4;
/** The line on top is wide enough to hide that the area below has straight pieces instead of waves. */
const CHORDS_BELOW_LINE = 3;

/** One piece of a side, by the way along the side and the distance from its straight line. */
interface Piece {
  readonly along: number;
  readonly depth: number;
  /** Null for a straight piece. */
  readonly handle: number | null;
}

/** One side with half of both corners, from the left to the right as seen from outside. */
interface Course {
  readonly pieces: readonly Piece[];
  readonly place: (along: number, depth: number) => Point;
  /** The way along the side at a point, as long as it is there. */
  readonly direction: (along: number, depth: number) => Point;
  readonly inner: (along: number) => Point;
  /** Where the corners end and begin. */
  readonly straight: { readonly from: number; readonly to: number };
}

export function isRough(edge: FrameEdge): boolean {
  return edge === 'wavy' || edge === 'torn' || edge === 'zigzag';
}

/**
 * Clockwise from the upper left. Rough sides need corners that are a little round, and no corner is
 * rounder than its sides allow. A line that ends at a corner keeps a straight part to be seen.
 */
export function radiiOf(form: FrameForm): CornerRadii {
  const { width, height, radius, roundAt, edges } = form;
  const least = patternOf(form).depth * LEAST_RADIUS;
  const at = (before: FrameSide, after: FrameSide): number => {
    const own = [before, after, 'all'].includes(roundAt) ? radius : 0;
    const needed = isRough(edges[before]) || isRough(edges[after]) ? least : 0;
    const lengthOf = (side: FrameSide): number =>
      ['top', 'bottom'].includes(side) ? width : height;
    const drawn = [before, after].filter((side) => edges[side] !== 'none');
    const most = drawn.length === 1 ? drawn.map((side) => lengthOf(side) / 3) : [];
    return Math.min(Math.max(own, needed), width / 2, height / 2, ...most);
  };
  return [at('left', 'top'), at('top', 'right'), at('right', 'bottom'), at('bottom', 'left')];
}

/** How far a point lies within the straight line around the frame, negative if it is outside. */
export function depthWithin(form: FrameForm, { x, y }: Point): number {
  const [upperLeft, upperRight, lowerRight, lowerLeft] = radiiOf(form);
  const isLeft = x < form.width / 2;
  const [upper, lower] = isLeft ? [upperLeft, lowerLeft] : [upperRight, lowerRight];
  const radius = y < form.height / 2 ? upper : lower;
  const across = Math.abs(x - form.width / 2) - form.width / 2 + radius;
  const down = Math.abs(y - form.height / 2) - form.height / 2 + radius;
  const beyond = Math.hypot(Math.max(across, 0), Math.max(down, 0));
  return radius - beyond - Math.min(Math.max(across, down), 0);
}

export function patternOf({ width, height }: Size): {
  readonly depth: number;
  readonly scale: number;
} {
  const scale = Math.max(1, Math.max(width, height) / FULL_PATTERN);
  return { depth: Math.min(DEPTH * scale, Math.min(width, height) * DEEPEST), scale };
}

/**
 * The line along one side, from the middle of one corner to that of the next. Beside a side without a
 * line it ends where the corner begins.
 */
export function sidePath(form: FrameForm, side: FrameSide): PathCommand[] {
  const course = courseOf(form, side);
  const from = isOpenBeside(form, side, -1) ? course.straight.from : 0;
  const to = isOpenBeside(form, side, 1) ? course.straight.to : Infinity;
  const pieces = course.pieces.filter(
    ({ along }) => along > from - ROUNDING && along < to + ROUNDING,
  );
  return pathAlong({ ...course, pieces }, null);
}

/** The line around everything. */
export function roughOutline(form: FrameForm): PathCommand[] {
  const [first, ...others] = frameSides.map((side) => sidePath(form, side));
  return [...(first ?? []), ...others.flatMap(([, ...commands]) => commands), ['Z']];
}

/** The area within, in overlapping parts. */
export function roughArea(form: FrameForm): PathCommand[] {
  const { width, height } = form;
  const { depth, scale } = patternOf(form);
  const inset = depth * INNER;
  const chords = Math.ceil(CHORDS_BELOW_LINE * Math.sqrt(scale));
  const courses = frameSides.map((side) => ({ side, course: courseOf(form, side) }));
  return [
    ...sheetPath(grow({ x: 0, y: 0, width, height }, -inset), radiiOf(form), inset),
    ...courses.flatMap(({ side, course }) => {
      const perArea = form.edges[side] === 'wavy' ? WAVES_PER_AREA : PIECES_PER_AREA;
      return areasAlong(course, perArea, chords);
    }),
    ...cornerAreas(
      courses.map(({ course }) => course),
      chords,
    ),
  ];
}

/** Two sides only touch each other in the corner between them, where a gap would shine through. */
function cornerAreas(courses: readonly Course[], chords: number): PathCommand[] {
  return courses.flatMap((course, index) => {
    const next = courses[(index + 1) % courses.length] ?? course;
    return areaWithin(chords, [
      { ...course, pieces: course.pieces.slice(-2) },
      { ...next, pieces: next.pieces.slice(0, 2) },
    ]);
  });
}

/** From the line along one or two sides to where the inner part has begun already. */
function areaWithin(
  chords: number,
  [first, last = first]: readonly [Course, Course?],
): PathCommand[] {
  const [from, to] = [first.pieces[0], last.pieces.at(-1)];
  if (from === undefined || to === undefined) return [];
  const [end, start] = [last.inner(to.along), first.inner(from.along)];
  const [, ...more] = last === first ? [] : pathAlong(last, chords);
  return [
    ...pathAlong(first, chords),
    ...more,
    ['L', end.x, end.y],
    ['L', start.x, start.y],
    ['Z'],
  ];
}

function areasAlong(course: Course, perArea: number, chords: number): PathCommand[] {
  const { pieces } = course;
  const step = perArea - 1;
  const count = Math.max(1, Math.ceil((pieces.length - 2) / step));
  return range(count).flatMap((index) =>
    areaWithin(chords, [
      { ...course, pieces: pieces.slice(index * step, index * step + perArea + 1) },
    ]),
  );
}

/** With curves, or with this many straight pieces for each of them. */
function pathAlong({ pieces, place, direction }: Course, chords: number | null): PathCommand[] {
  return pieces.flatMap((piece, index): PathCommand[] => {
    const { x, y } = place(piece.along, piece.depth);
    const before = pieces[index - 1];
    if (before === undefined) return [['M', x, y]];
    if (piece.handle === null) return [['L', x, y]];
    const from = place(before.along, before.depth);
    const length = (piece.along - before.along) * piece.handle;
    const [out, back] = [
      direction(before.along, before.depth),
      direction(piece.along, piece.depth),
    ];
    const first = { x: from.x + out.x * length, y: from.y + out.y * length };
    const second = { x: x - back.x * length, y: y - back.y * length };
    if (chords === null) return [['C', first.x, first.y, second.x, second.y, x, y]];
    return range(chords).map((step) => {
      const at = pointOnCurve([from, first, second, { x, y }], (step + 1) / chords);
      return ['L', at.x, at.y];
    });
  });
}

function pointOnCurve([a, b, c, d]: readonly [Point, Point, Point, Point], share: number): Point {
  const rest = 1 - share;
  const [ofA, ofB] = [rest * rest * rest, 3 * rest * rest * share];
  const [ofC, ofD] = [3 * rest * share * share, share * share * share];
  return {
    x: ofA * a.x + ofB * b.x + ofC * c.x + ofD * d.x,
    y: ofA * a.y + ofB * b.y + ofC * c.y + ofD * d.y,
  };
}

/** Whether the side before or after it has no line. */
function isOpenBeside(form: FrameForm, side: FrameSide, step: 1 | -1): boolean {
  const next = frameSides.at((frameSides.indexOf(side) + step) % 4) ?? side;
  return form.edges[next] === 'none';
}

function courseOf(form: FrameForm, side: FrameSide): Course {
  const { width, height } = form;
  const length = side === 'top' || side === 'bottom' ? width : height;
  const { depth, scale } = patternOf(form);
  const index = frameSides.indexOf(side);
  const radii = radiiOf(form);
  const bend = { first: radii[index] ?? 0, last: radii[(index + 1) % 4] ?? 0, length };
  const { from, to, whole, pointAt, directionAt } = bentWay(bend);
  const placed = (point: Point): Point => onSide(side, point, form);
  const place = (along: number, inwards: number): Point => placed(pointAt(along, inwards));
  const isRoomy = (radius: number): boolean => radius >= 2 * depth;
  // Half a wave that is longer than the bend would swing out of the frame.
  const isBentToo = (radius: number): boolean =>
    isRoomy(radius) && (radius * Math.PI) / 4 >= (WAVE * scale) / 2;
  return {
    pieces: piecesOf(form.edges[side], {
      ...{ whole, depth, scale, seed: index },
      from: { at: from, isBentToo: !isOpenBeside(form, side, -1) && isBentToo(bend.first) },
      to: { at: to, isBentToo: !isOpenBeside(form, side, 1) && isBentToo(bend.last) },
    }),
    place,
    straight: { from, to },
    direction: (along, inwards) => {
      const turned = placed(directionAt(along, inwards));
      const zero = placed({ x: 0, y: 0 });
      return { x: turned.x - zero.x, y: turned.y - zero.y };
    },
    inner: (along) => {
      const least = depth * OVERLAP;
      if (isRoomy(along < whole / 2 ? bend.first : bend.last)) return place(along, least);
      const { x, y } = place(along, 0);
      return {
        x: Math.min(Math.max(x, least), width - least),
        y: Math.min(Math.max(y, least), height - least),
      };
    },
  };
}

interface BentWay {
  /** Where the straight part begins and ends, and how long all of it is. */
  readonly from: number;
  readonly to: number;
  readonly whole: number;
  readonly pointAt: (along: number, inwards: number) => Point;
  readonly directionAt: (along: number, inwards: number) => Point;
}

/** A side as seen from outside, with half of the corner at both ends. */
function bentWay(side: { first: number; last: number; length: number }): BentWay {
  const { first, last, length } = side;
  const from = (first * Math.PI) / 4;
  const to = from + length - first - last;
  const whole = to + (last * Math.PI) / 4;
  /** Around the middle of a corner, negative before the straight part. */
  const turnAt = (along: number): { angle: number; radius: number } => {
    if (along < from) return { angle: (along - from) / first, radius: first };
    return along > to ? { angle: (along - to) / last, radius: last } : { angle: 0, radius: 0 };
  };
  return {
    ...{ from, to, whole },
    pointAt: (along, inwards) => {
      const { angle, radius } = turnAt(along);
      const straight = Math.min(Math.max(along - from, 0), to - from);
      const reach = radius - inwards;
      return {
        x: first + straight + reach * Math.sin(angle),
        y: radius - reach * Math.cos(angle),
      };
    },
    directionAt: (along, inwards) => {
      const { angle, radius } = turnAt(along);
      const share = angle === 0 ? 1 : (radius - inwards) / radius;
      return { x: Math.cos(angle) * share, y: Math.sin(angle) * share };
    },
  };
}

/** From coordinates along a side and into the frame to those of the frame. */
function onSide(side: FrameSide, { x, y }: Point, { width, height }: Size): Point {
  switch (side) {
    case 'top':
      return { x, y };
    case 'right':
      return { x: width - y, y: x };
    case 'bottom':
      return { x: width - x, y: height - y };
    case 'left':
      return { x: y, y: height - x };
  }
}

interface Extent {
  readonly whole: number;
  readonly depth: number;
  readonly scale: number;
  readonly seed: number;
  /** Ends of the straight part, and whether the pattern goes on around the corner. Tight ones stay as they are. */
  readonly from: { readonly at: number; readonly isBentToo: boolean };
  readonly to: { readonly at: number; readonly isBentToo: boolean };
}

function piecesOf(edge: FrameEdge, extent: Extent): Piece[] {
  const { whole } = extent;
  const from = isRough(edge) && extent.from.isBentToo ? 0 : extent.from.at;
  const to = isRough(edge) && extent.to.isBentToo ? whole : extent.to.at;
  const corner = (along: number): Piece => ({ along, depth: 0, handle: ARC_HANDLE });
  return [
    { along: 0, depth: 0, handle: null },
    ...(from === 0 ? [] : [corner(from)]),
    ...patternPieces(edge, to - from, extent).map((piece) => ({
      ...piece,
      along: from + piece.along,
    })),
    ...(to === whole ? [] : [corner(whole)]),
  ];
}

/** Whole waves and tears, so that every side begins and ends on its straight line. */
function patternPieces(edge: FrameEdge, length: number, extent: Extent): Piece[] {
  const { depth, scale, seed } = extent;
  if (edge === 'wavy') {
    const halves = 2 * Math.max(1, Math.round(length / (WAVE * scale)));
    return range(halves).map((index) => ({
      along: ((index + 1) * length) / halves,
      depth: index % 2 === 0 ? depth : 0,
      handle: WAVE_HANDLE,
    }));
  }
  if (edge === 'zigzag') {
    const halves = 2 * Math.max(1, Math.round(length / (TOOTH * scale)));
    return range(halves).map((index) => ({
      along: ((index + 1) * length) / halves,
      depth: index % 2 === 0 ? depth : 0,
      handle: null,
    }));
  }
  const end: Piece = { along: length, depth: 0, handle: null };
  if (edge !== 'torn') return [end];
  const count = Math.max(2, Math.round(length / (TEAR * scale)));
  const step = length / count;
  const tears = range(count - 1).map((index): Piece => {
    const along = (index + 1 + 0.7 * (chance(seed, 2 * index) - 0.5)) * step;
    const wanted = depth * (0.1 + 0.85 * chance(seed, 2 * index + 1));
    // Two sides must not cross in the corner between them.
    const most = 0.6 * Math.min(along, length - along);
    return { along, depth: Math.min(wanted, most), handle: null };
  });
  return [...tears, end];
}

/** From 0 to 1, and the same for everybody. */
function chance(seed: number, index: number): number {
  let mixed = Math.imul(seed * 7_919 + index + 1, 0x9e3779b1);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 0x1_0000_0000;
}
