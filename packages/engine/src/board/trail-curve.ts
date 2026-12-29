import type { Point } from '@zukumi/model';

export interface TimedPlace {
  readonly at: Point;
  readonly time: number;
}

/** A piece of a curve that bends towards a place between its ends. */
interface Bend {
  readonly from: Point;
  readonly towards: Point;
  readonly to: Point;
  readonly start: number;
  readonly end: number;
}

/** A smooth curve along the places. It begins at the first and ends at the last. */
export function curveAlong(places: readonly TimedPlace[]): Bend[] {
  return places.map((place, index) => {
    const start = between(places[index - 1] ?? place, place);
    const end = between(place, places[index + 1] ?? place);
    return { from: start.at, towards: place.at, to: end.at, start: start.time, end: end.time };
  });
}

/** The part of the curve drawn in this time as the way of an SVG path, empty if there is none. */
export function wayBetween(curve: readonly Bend[], start: number, end: number): string {
  const parts = curve
    .filter((bend) => bend.end >= start && bend.start <= end)
    .map((bend) => cut(bend, shareAt(bend, start, 0), shareAt(bend, end, 1)));
  const [first] = parts;
  if (first === undefined) return '';
  const bends = parts.map(({ towards, to }) => `Q${written(towards)} ${written(to)}`);
  return `M${written(first.from)}${bends.join('')}`;
}

function between(one: TimedPlace, other: TimedPlace): TimedPlace {
  return { at: mixed(one.at, other.at, 0.5), time: (one.time + other.time) / 2 };
}

/** How far along the bend a time is. A bend without a duration is never cut. */
function shareAt({ start, end }: Bend, time: number, whole: number): number {
  if (end === start) return whole;
  return Math.min(1, Math.max(0, (time - start) / (end - start)));
}

function cut(bend: Bend, first: number, last: number): Pick<Bend, 'from' | 'to' | 'towards'> {
  const { from, towards, to } = bend;
  const pointAt = (one: number, other: number): Point =>
    mixed(mixed(from, towards, one), mixed(towards, to, one), other);
  return {
    from: pointAt(first, first),
    towards: pointAt(first, last),
    to: pointAt(last, last),
  };
}

function mixed(one: Point, other: Point, share: number): Point {
  return { x: one.x + (other.x - one.x) * share, y: one.y + (other.y - one.y) * share };
}

const written = ({ x, y }: Point): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
