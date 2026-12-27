import {
  isInTurnedRect,
  type CaptionPlace,
  type ConnectorProps,
  type Point,
  type TurnedRect,
} from '@zukumi/model';
import { grow, type Size } from '../geometry.ts';
import type { Course } from './way.ts';

type Direction = ConnectorProps['textDirection'];

/** Between a text and the line that is interrupted for it. */
export const CAPTION_GAP = 4;
/** Distance between the points of a way that are looked at first. */
export const STRIDE = 8;
/** On a very long way they are further apart. */
export const MOST_STRIDES = 2_000;
/** Half of the piece whose direction counts for a point on a curve. */
const HEADING_REACH = 0.5;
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
  { at, offset }: CaptionPlace,
  { size, direction }: CaptionLook,
): TurnedRect {
  const anchor = course.at(at * course.length);
  const heading = headingAt(course, at * course.length);
  const beside = { x: -heading.y, y: heading.x };
  const by = offset === 0 ? 0 : offset + Math.sign(offset) * reachOf(beside, size, direction);
  const { width, height } = size;
  return {
    x: anchor.x + beside.x * by - width / 2,
    y: anchor.y + beside.y * by - height / 2,
    width,
    height,
    rotation: direction === 'along' ? readableAngle(heading) : 0,
    turnsAround: 'center',
  };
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
  return (Math.abs(beside.x) * width + Math.abs(beside.y) * height) / 2;
}

/** Degrees. Nobody has to read upside down, and upright text reads from below. */
function readableAngle({ x, y }: Point): number {
  const isBackwards = x < 0 || (x === 0 && y > 0);
  return (Math.atan2(isBackwards ? -y : y, Math.abs(x)) * 180) / Math.PI;
}
