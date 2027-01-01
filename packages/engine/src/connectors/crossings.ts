import type { Id, PathCommand, Point, TurnedRect } from '@zukumi/model';
import { isInTurnedRect } from '@zukumi/model';
import { reachOver } from './bow-reach.ts';
import type { Course, Straight } from './way.ts';

/** Where a line runs across another one below it. */
export interface Crossing {
  readonly line: Id;
  /** Distance from the start of the upper line. */
  readonly at: number;
  /** How far the bow reaches to every side. */
  readonly reach: number;
}

/** What counts of a connector where others run across it. */
export interface RunningLine {
  readonly id: Id;
  /** From one side of all that is drawn to the other. */
  readonly strokeWidth: number;
  readonly straights: readonly Straight[];
  /** Distances between which there are no tips. */
  readonly between: readonly [number, number];
  /** Around its texts. */
  readonly covers: readonly TurnedRect[];
}

/** A bow over one or several lines. */
interface Bow {
  readonly from: number;
  readonly to: number;
  readonly height: number;
}

/** The lower line has to run on for this long behind the crossing, otherwise that is a corner. */
const RUN_ON = 2;
/** Sine of the angle below which two lines rather run beside each other. */
const LEAST_ANGLE = 0.25;
/** Bows closer to each other than this become one. */
const LEAST_GAP = 4;
/** Slope that calculating may leave of an upright line. */
const NO_SLOPE = 1e-6;
/** Distance of the control points that makes four curves a circle, as a share of the radius. */
const ROUNDNESS = 0.5523;

/** All places where a line needs a bow over a lower one. Corners, tips and texts have none. */
export function crossingsOver(upper: RunningLine, lower: RunningLine): Crossing[] {
  const reach = reachOver(upper.strokeWidth, lower.strokeWidth);
  return upper.straights.flatMap((own) =>
    lower.straights.flatMap((other): Crossing[] => {
      const place = meetingOf(own, other);
      if (place === null || !hasRoom(own, place.own, reach)) return [];
      if (!hasRoom(other, place.other, RUN_ON) || !isPlain(lower, other, place.other)) return [];
      return [{ line: lower.id, at: own.start + place.own, reach }];
    }),
  );
}

function hasRoom({ length }: Straight, at: number, room: number): boolean {
  return at >= room && at <= length - room;
}

function isPlain({ between: [from, to], covers }: RunningLine, on: Straight, at: number): boolean {
  const distance = on.start + at;
  if (distance < from || distance > to) return false;
  return covers.every((box) => !isInTurnedRect(box, pointOn(on, at)));
}

function pointOn({ from, to, length }: Straight, at: number): Point {
  const share = at / length;
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}

/** Distances along both pieces to where their lines meet, null if they are almost parallel. */
function meetingOf(own: Straight, other: Straight): { own: number; other: number } | null {
  if (own.length === 0 || other.length === 0) return null;
  const [a, b] = [directionOf(own), directionOf(other)];
  const turn = a.x * b.y - a.y * b.x;
  if (Math.abs(turn) < LEAST_ANGLE) return null;
  const apart = { x: other.from.x - own.from.x, y: other.from.y - own.from.y };
  return {
    own: (apart.x * b.y - apart.y * b.x) / turn,
    other: (apart.x * a.y - apart.y * a.x) / turn,
  };
}

function directionOf({ from, to, length }: Straight): Point {
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

/** Whether both would lead to the same drawing. */
export function areSameCrossings(one: readonly Crossing[], other: readonly Crossing[]): boolean {
  return (
    one.length === other.length &&
    one.every(({ line, at, reach }, index) => {
      const its = other[index];
      return its?.line === line && its.reach === reach && Math.abs(its.at - at) < 1e-3;
    })
  );
}

/** A part of a way with bows at the crossings that have room between its limits. */
export function bowedPart(
  course: Course,
  [from, to]: readonly [number, number],
  crossings: readonly Crossing[],
): PathCommand[] {
  const bows = bowsAt(crossings.filter(({ at, reach }) => at - reach >= from && at + reach <= to));
  if (bows.length === 0) return course.between(from, to);
  const start = course.at(from);
  const path: PathCommand[] = [['M', start.x, start.y]];
  let reached = from;
  for (const bow of bows) {
    path.push(...course.between(reached, bow.from).slice(1), ...bowPath(course, bow));
    reached = bow.to;
  }
  return [...path, ...course.between(reached, to).slice(1)];
}

function bowsAt(crossings: readonly Crossing[]): Bow[] {
  const bows: Bow[] = [];
  for (const { at, reach } of crossings.toSorted((a, b) => a.at - b.at)) {
    const last = bows.at(-1);
    const own = { from: at - reach, to: at + reach, height: reach };
    if (last === undefined || own.from - last.to >= LEAST_GAP) {
      bows.push(own);
      continue;
    }
    bows[bows.length - 1] = {
      from: Math.min(last.from, own.from),
      to: Math.max(last.to, own.to),
      height: Math.max(last.height, own.height),
    };
  }
  return bows;
}

/** Up, or to the right on an upright line, whichever way it leads. */
function bowPath(course: Course, { from, to, height }: Bow): PathCommand[] {
  const [start, end] = [course.at(from), course.at(to)];
  const along = { x: (end.x - start.x) / (to - from), y: (end.y - start.y) / (to - from) };
  const isUpright = Math.abs(along.x) < NO_SLOPE;
  const side = (isUpright ? along.y > 0 : along.x > 0) ? 1 : -1;
  const at = (distance: number, up: number): [number, number] => [
    start.x + along.x * distance + along.y * side * up,
    start.y + along.y * distance - along.x * side * up,
  ];
  const width = to - from;
  const rest = height * (1 - ROUNDNESS);
  const first: PathCommand = [
    ...(['C', ...at(0, height - rest)] as const),
    ...at(rest, height),
    ...at(height, height),
  ];
  const last: PathCommand = [
    ...(['C', ...at(width - rest, height)] as const),
    ...at(width, height - rest),
    ...at(width, 0),
  ];
  return width > 2 * height ? [first, ['L', ...at(width - height, height)], last] : [first, last];
}
