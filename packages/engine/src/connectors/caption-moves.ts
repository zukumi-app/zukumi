import { without, type CaptionPlace, type Point } from '@zukumi/model';
import { clamp } from '../geometry.ts';
import {
  type CaptionLook,
  gapBetween,
  headingAt,
  middleBeside,
  MOST_BESIDE,
  MOST_STRIDES,
  type PlaceOnLine,
  placesOn,
  reachOf,
  sideOf,
  STRIDE,
  towardsSide,
} from './captions.ts';
import type { Course } from './way.ts';

/** Least distance of a text beside the line. Closer, its corners would interrupt a slanting line. */
export const BESIDE_GAP = 6;
const FINEST_STRIDE = 0.05;

export interface CaptionMove {
  readonly from: CaptionPlace;
  /** Where the middle of the text is wanted. */
  readonly to: Point;
  /** This close to the line the text jumps onto it, in units of the board. */
  readonly snap: number;
}

/**
 * The place of a text whose middle a person wants at a point. It slides along the line from where it
 * was, so that it never jumps to another part of the way that only comes close by chance.
 */
export function captionMoved(
  course: Course,
  look: CaptionLook,
  { from, to, snap }: CaptionMove,
): CaptionPlace {
  const nearest = nearestOn(course, to);
  if (nearest.distance <= snapReach(snap, reachAt(course, nearest.at, look), look)) {
    return placedFrom(from, { at: shareOf(course, nearest.at), offset: 0 }, look.direction);
  }
  const placeAt = placesOn(course, look);
  const missAt = (distance: number): number => {
    const place = placeAt(distance);
    const middle = middleBeside(place, offsetAt(place, look, to), look);
    return Math.hypot(middle.x - to.x, middle.y - to.y);
  };
  const at = slide(course, missAt, from.at * course.length, STRIDE);
  const offset = offsetAt(placeAt(at), look, to);
  return placedFrom(from, { at: shareOf(course, at), offset }, look.direction);
}

/** A text across the line is long in this direction, so it changes over halfway to its next place. */
function snapReach(snap: number, reach: number, { direction }: CaptionLook): number {
  if (snap === 0 || direction !== 'across') return Math.min(snap, reach);
  return Math.max(snap, (reach + BESIDE_GAP) / 2);
}

/** The next place of a text, with its own look. One across the line keeps its reading direction on it. */
export function placedFrom(
  from: CaptionPlace,
  to: Pick<CaptionPlace, 'at' | 'offset'>,
  direction: CaptionLook['direction'],
): CaptionPlace {
  const side = sideOf(from);
  const place = { ...without(from, 'side'), ...to };
  return direction !== 'across' || to.offset !== 0 || side === undefined
    ? place
    : { ...place, side };
}

/** How far a text with its middle there is from the line, as far as it may be. */
function offsetAt(place: PlaceOnLine, { size, direction }: CaptionLook, to: Point): number {
  const { anchor, heading, around } = place;
  const [x, y] = [to.x - anchor.x, to.y - anchor.y];
  const side = y * heading.x < x * heading.y ? -1 : 1;
  const beside = towardsSide(place, side);
  const gap =
    around.length === 0
      ? x * beside.x + y * beside.y - reachOf(beside, size, direction)
      : gapBetween(to, size, around);
  return side * clamp(gap, BESIDE_GAP, MOST_BESIDE);
}

/** The point of the way that is closest to another one, as a share of the way. */
export function nearestShare(course: Course, point: Point): number {
  return shareOf(course, nearestOn(course, point).at);
}

function nearestOn(course: Course, point: Point): { at: number; distance: number } {
  const stride = Math.max(STRIDE, course.length / MOST_STRIDES);
  let at = 0;
  let distance = Infinity;
  for (let next = 0; next < course.length + stride; next += stride) {
    const place = Math.min(next, course.length);
    const own = distanceTo(course, place, point);
    if (own < distance) [at, distance] = [place, own];
  }
  at = slide(course, (place) => distanceTo(course, place, point), at, stride / 2);
  return { at, distance: distanceTo(course, at, point) };
}

/** Goes along the way as long as that leads to a smaller miss. */
function slide(
  course: Course,
  missAt: (distance: number) => number,
  from: number,
  stride: number,
): number {
  let best = { place: from, miss: missAt(from) };
  for (let step = stride; step >= FINEST_STRIDE;) {
    const { place: at, miss: least } = best;
    const next = [at - step, at + step]
      .map((place) => Math.min(course.length, Math.max(0, place)))
      .map((place) => ({ place, miss: missAt(place) }))
      .find(({ miss }) => miss < least);
    if (next === undefined) step /= 2;
    else best = next;
  }
  return best.place;
}

function distanceTo(course: Course, at: number, { x, y }: Point): number {
  const place = course.at(at);
  return Math.hypot(place.x - x, place.y - y);
}

function shareOf({ length }: Course, distance: number): number {
  return length === 0 ? 0.5 : Math.round((distance / length) * 1e6) / 1e6;
}

function reachAt(course: Course, distance: number, { size, direction }: CaptionLook): number {
  const { x, y } = headingAt(course, distance);
  return reachOf({ x: -y, y: x }, size, direction);
}
