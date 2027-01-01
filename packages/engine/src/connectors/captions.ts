import {
  isInTurnedRect,
  type CaptionPlace,
  type ConnectorProps,
  type Point,
  type TurnedRect,
} from '@zukumi/model';
import { clamp, grow, type Size } from '../geometry.ts';
import { range } from '../range.ts';
import type { Course } from './way.ts';

type Direction = ConnectorProps['textDirection'];
type Side = CaptionPlace['side'] | undefined;

/** Between a text and the line that is interrupted for it. */
export const CAPTION_GAP = 4;
/** Between the line and a text beside it. Further away nobody sees what it belongs to. */
export const MOST_BESIDE = 24;
/** Distance between the points of a way that are looked at first. */
export const STRIDE = 8;
/** On a very long way they are further apart. */
export const MOST_STRIDES = 2_000;
/** Distance between the points at which a curve is looked at for a text beside it. */
const AROUND_STRIDE = 4;
const MOST_AROUND = 400;
/** Gradually, so that a text led along the line does not jump where another part begins to count. */
const SLACK = 0.5;
/** Half of the angle in which a text goes over from above a line to beside it. */
const SMOOTH_REACH = Math.PI / 15;
/** Nobody sees a smaller difference. */
const FINE = 0.01;
/** Half of the piece whose direction counts for a point on a curve. */
const HEADING_REACH = 0.5;
/** Degrees up to which a text across the line can still be read. */
const MOST_TURNED = 120;
/** What calculating leaves of a line that is upright or level. */
const NO_SLOPE = 1e-6;

/** What the place of a text is calculated from. */
export interface CaptionLook {
  readonly size: Size;
  readonly direction: Direction;
}

/** The text on or beside the line. The distance leaves a gap of the same width however long it is. */
export function captionBox(
  course: Course,
  caption: CaptionPlace,
  { size, direction }: CaptionLook,
): TurnedRect {
  const look = { size, direction };
  const distance = caption.at * course.length;
  const gap = nearLine(caption.offset);
  // On the line itself nothing around it counts.
  const { x, y } =
    gap === 0 ? course.at(distance) : middleBeside(placesOn(course, look)(distance), gap, look);
  const { width, height } = size;
  return {
    x: x - width / 2,
    y: y - height / 2,
    width,
    height,
    rotation: angleOf(headingAt(course, distance), direction, sideOf(caption)),
    turnsAround: 'center',
  };
}

/** Where a text belongs to a line. */
export interface PlaceOnLine {
  readonly anchor: Point;
  readonly heading: Point;
  /** The curve around it. Empty where the line runs straight, because its direction is enough there. */
  readonly around: readonly NearPoint[];
}

interface NearPoint {
  readonly point: Point;
  /** How much closer a text may come to it. More for every step away from the place of the text. */
  readonly slack: number;
}

/** Finds the places a text can have on a line. */
export function placesOn(
  course: Course,
  { size: { width, height }, direction }: CaptionLook,
): (distance: number) => PlaceOnLine {
  const isStraight = direction !== 'level' || course.straights.length > 0;
  const stride = Math.max(AROUND_STRIDE, course.length / MOST_AROUND);
  const points = isStraight
    ? []
    : range(Math.floor(course.length / stride) + 1).map((step) => ({
        distance: step * stride,
        point: course.at(step * stride),
      }));
  const near = (width + height) / 2 + MOST_BESIDE;
  // From there on even a point below the middle of the text would be far enough away.
  const most = MOST_BESIDE + height;
  return (distance) => ({
    anchor: course.at(distance),
    heading: headingAt(course, distance),
    around: points.flatMap((each) => {
      const slack = Math.max(0, Math.abs(each.distance - distance) - near) * SLACK;
      return slack < most ? { point: each.point, slack } : [];
    }),
  });
}

/**
 * The direction from the point of a level text to its middle. It stands above or below a flat line
 * and beside a steep one, where both are at the same height. In between it goes over smoothly.
 */
function wayOut(beside: Point, size: Size): Point {
  const steepness = steepnessOf(beside, size);
  const [x, y] = [Math.sign(beside.x) * steepness, Math.sign(beside.y) * (1 - steepness)];
  const length = Math.hypot(x, y);
  return { x: x / length, y: y / length };
}

/** From 0 for a flat line to 1 for a steep one. The wider the text, the sooner a line is steep. */
function steepnessOf(beside: Point, { width, height }: Size): number {
  const angle = Math.atan2(Math.abs(beside.x), Math.abs(beside.y));
  const border = Math.atan2(Math.sqrt(height), Math.sqrt(width));
  const reach = Math.min(SMOOTH_REACH, border, Math.PI / 2 - border);
  if (reach === 0) return angle < border ? 0 : 1;
  const share = clamp((angle - border + reach) / (2 * reach), 0, 1);
  return share ** 2 * (3 - 2 * share);
}

/** The middle of a text whose edge keeps this gap to the line, on the right for a positive one. */
export function middleBeside(place: PlaceOnLine, gap: number, look: CaptionLook): Point {
  const { anchor, around } = place;
  const { size, direction } = look;
  const beside = towardsSide(place, gap);
  const out = direction !== 'level' ? beside : wayOut(beside, size);
  const reach = Math.abs(gap) + reachOf(beside, size, direction);
  const straight = reach / (out.x * beside.x + out.y * beside.y);
  const start = led(anchor, out, straight);
  if (around.length === 0) return start;
  const isClear = (middle: Point): boolean => gapBetween(middle, size, around) >= Math.abs(gap);
  // Outside of a curve the line falls back, and the text follows it. Inside it has to make room.
  if (isClear(start)) {
    return led(
      anchor,
      out,
      leastOf((by) => isClear(led(anchor, out, by)), [0, straight]),
    );
  }
  const canMove = (by: number): boolean => isClear(led(start, beside, by));
  const most = size.width + size.height;
  let room = STRIDE;
  while (room < most && !canMove(room)) room += STRIDE;
  return led(start, beside, leastOf(canMove, [room - STRIDE, room]));
}

/** Across the line, with the length 1. */
export function towardsSide({ heading }: PlaceOnLine, gap: number): Point {
  const side = gap < 0 ? -1 : 1;
  return { x: -heading.y * side, y: heading.x * side };
}

function led(from: Point, way: Point, by: number): Point {
  return { x: from.x + way.x * by, y: from.y + way.y * by };
}

/** Between the edge of a level text and the curve around its place, less than 0 where it covers it. */
export function gapBetween(
  middle: Point,
  { width, height }: Size,
  around: readonly NearPoint[],
): number {
  return Math.min(
    ...around.map(({ point, slack }) => {
      const across = Math.abs(point.x - middle.x) - width / 2;
      const down = Math.abs(point.y - middle.y) - height / 2;
      const outside = Math.hypot(Math.max(0, across), Math.max(0, down));
      return outside + Math.min(0, Math.max(across, down)) + slack;
    }),
  );
}

/** The least value that fulfils a condition, between one that does not and one that does. */
function leastOf(
  isEnough: (value: number) => boolean,
  [from, to]: readonly [from: number, to: number],
): number {
  let [low, high] = [from, to];
  while (high - low > FINE) {
    const middle = (low + high) / 2;
    if (isEnough(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/** The same distance on the same side, or the largest one a text may have. */
export function nearLine(offset: number): number {
  return clamp(offset, -MOST_BESIDE, MOST_BESIDE);
}

/** Pieces of the way between two distances from its start that no text lies on. */
export function uncoveredParts(
  course: Course,
  covers: readonly { readonly at: number; readonly box: TurnedRect }[],
  [from, to]: readonly [number, number],
): (readonly [number, number])[] {
  const gaps = covers
    .flatMap(({ at, box }) => coveredParts(course, box, at * course.length))
    .sort(([a], [b]) => a - b);
  const parts: (readonly [number, number])[] = [];
  let reached = from;
  for (const [start, end] of gaps) {
    if (start > reached) parts.push([reached, Math.min(start, to)]);
    reached = Math.max(reached, end);
  }
  if (to > reached) parts.push([reached, to]);
  return parts.filter(([start, end]) => start < end);
}

/** Looks from the place of the text in both directions, so that its own gap is found first. */
function coveredParts(course: Course, box: TurnedRect, anchor: number): [number, number][] {
  const cover = { ...box, ...grow(box, CAPTION_GAP) };
  const isCovered = (distance: number): boolean => isInTurnedRect(cover, course.at(distance));
  const stride = Math.max(STRIDE, course.length / MOST_STRIDES);
  const parts: [number, number][] = [];
  let reached = -1;
  for (let at = anchor % stride; at <= course.length; at += stride) {
    if (at <= reached || !isCovered(at)) continue;
    const start = leave(course, at, -1, isCovered);
    reached = leave(course, at, 1, isCovered);
    parts.push([start, reached]);
  }
  return parts;
}

function leave(
  course: Course,
  from: number,
  step: 1 | -1,
  isCovered: (distance: number) => boolean,
): number {
  let distance = from;
  while (distance > 0 && distance < course.length && isCovered(distance)) distance += step;
  return distance;
}

/** The direction in which the way leads on, with the length 1. */
export function headingAt(course: Course, distance: number): Point {
  const before = course.at(Math.max(0, distance - HEADING_REACH));
  const after = course.at(Math.min(course.length, distance + HEADING_REACH));
  const length = Math.hypot(after.x - before.x, after.y - before.y);
  if (length === 0) return { x: 1, y: 0 };
  return { x: levelled((after.x - before.x) / length), y: levelled((after.y - before.y) / length) };
}

function levelled(slope: number): number {
  return Math.abs(slope) < NO_SLOPE ? 0 : slope;
}

/** How far a text reaches from its middle towards the line. */
export function reachOf(beside: Point, { width, height }: Size, direction: Direction): number {
  if (direction === 'along') return height / 2;
  if (direction === 'across') return width / 2;
  return (Math.abs(beside.x) * width + Math.abs(beside.y) * height) / 2;
}

/** Which side of the line a text is on, or was on before it came onto the line. */
export function sideOf({ offset, side }: CaptionPlace): Side {
  if (offset === 0) return side;
  return offset < 0 ? 'left' : 'right';
}

function angleOf(heading: Point, direction: Direction, side: Side): number {
  switch (direction) {
    case 'level':
      return 0;
    case 'along':
      return readableAngle(heading);
    case 'across':
      return angleAcross(heading, side);
  }
}

/** The text reads away from the line, unless it would be upside down. */
function angleAcross({ x, y }: Point, side: Side): number {
  if (side === undefined) return readableAngle({ x: -y, y: x });
  const sign = side === 'left' ? -1 : 1;
  const angle = (Math.atan2(x * sign, -y * sign) * 180) / Math.PI;
  return Math.abs(angle) > MOST_TURNED ? angle - Math.sign(angle) * 180 : angle;
}

/** Degrees. Nobody has to read upside down, and upright text reads from below. */
function readableAngle({ x, y }: Point): number {
  const isBackwards = x < 0 || (x === 0 && y > 0);
  return (Math.atan2(isBackwards ? -y : y, Math.abs(x)) * 180) / Math.PI;
}
