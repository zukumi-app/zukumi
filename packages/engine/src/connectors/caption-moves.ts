import type { CaptionPlace, Point } from '@zukumi/model';
import { type CaptionLook, headingAt, MOST_STRIDES, reachOf, STRIDE } from './captions.ts';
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
  if (nearest.distance <= Math.min(snap, reachAt(course, nearest.at, look))) {
    return { at: shareOf(course, nearest.at), offset: 0 };
  }
  const at = slide(course, to, from.at * course.length, STRIDE);
  const anchor = course.at(at);
  const heading = headingAt(course, at);
  const side = (to.y - anchor.y) * heading.x - (to.x - anchor.x) * heading.y;
  const gap = Math.max(BESIDE_GAP, Math.abs(side) - reachAt(course, at, look));
  return { at: shareOf(course, at), offset: Math.sign(side) * gap };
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
  at = slide(course, point, at, stride / 2);
  return { at, distance: distanceTo(course, at, point) };
}

/** Goes along the way as long as that leads closer to the point. */
function slide(course: Course, point: Point, from: number, stride: number): number {
  let at = from;
  let distance = distanceTo(course, at, point);
  for (let step = stride; step >= FINEST_STRIDE;) {
    const next = closerThan(distance, course, point, [at - step, at + step]);
    if (next === null) step /= 2;
    else [at, distance] = [next, distanceTo(course, next, point)];
  }
  return at;
}

function closerThan(
  distance: number,
  course: Course,
  point: Point,
  places: readonly number[],
): number | null {
  const onCourse = places.map((place) => Math.min(course.length, Math.max(0, place)));
  return onCourse.find((place) => distanceTo(course, place, point) < distance) ?? null;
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
