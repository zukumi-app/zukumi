import type { Point, Rect } from '../base.ts';
import type { ConnectorEnd, LinePoint } from '../kinds/connector.ts';
import { toCoordinate } from '../kinds/definition.ts';
import type { BoardObject, ObjectOf } from '../objects.ts';
import { contactsOf, turnOf, type Lookup } from './contacts.ts';
import { placeOf } from './transform.ts';

/** Where the points lie that the way of a connector leads through. */
export function linePointsAt(
  { props: { start, end, points } }: ObjectOf<'connector'>,
  get: Lookup,
  rectOf: (target: BoardObject) => Rect,
): Point[] {
  if (points.length === 0) return [];
  const from = anchorageOf(start, get, rectOf);
  const to = anchorageOf(end, get, rectOf);
  return points.map(({ at, x, y }) => ({
    x: from.x + (to.x - from.x) * at + x,
    y: from.y + (to.y - from.y) * at + y,
  }));
}

/** What a connector has to save so that its way leads through these places. */
export function linePointsFrom(
  { props: { start, end } }: ObjectOf<'connector'>,
  places: readonly Point[],
  get: Lookup,
  rectOf: (target: BoardObject) => Rect,
): LinePoint[] {
  return pointsBetween(anchorageOf(start, get, rectOf), anchorageOf(end, get, rectOf), places);
}

/** Ends that let go of their objects, and where they lie from then on. */
export interface FreedEnds {
  readonly start?: Point | undefined;
  readonly end?: Point | undefined;
}

/** The points as they have to be saved to stay where they are. Null if nothing changes for them. */
export function linePointsFreed(
  connector: ObjectOf<'connector'>,
  freed: FreedEnds,
  get: Lookup,
  rectOf: (target: BoardObject) => Rect,
): LinePoint[] | null {
  const { start, end, points } = connector.props;
  if (points.length === 0) return null;
  const [from, to] = [anchorageOf(start, get, rectOf), anchorageOf(end, get, rectOf)];
  const next = { from: freed.start ?? from, to: freed.end ?? to };
  if (isSamePlace(from, next.from) && isSamePlace(to, next.to)) return null;
  return pointsBetween(next.from, next.to, linePointsAt(connector, get, rectOf));
}

function isSamePlace(one: Point, other: Point): boolean {
  return (
    toCoordinate(one.x) === toCoordinate(other.x) && toCoordinate(one.y) === toCoordinate(other.y)
  );
}

function pointsBetween(from: Point, to: Point, places: readonly Point[]): LinePoint[] {
  const [across, down] = [to.x - from.x, to.y - from.y];
  const squared = across ** 2 + down ** 2;
  return places.map(({ x, y }) => {
    const share = squared === 0 ? 0.5 : ((x - from.x) * across + (y - from.y) * down) / squared;
    const at = Math.round(Math.min(1, Math.max(0, share)) * 1e6) / 1e6;
    return {
      at,
      // Adding zero turns -0 into 0, which would count as a change.
      x: toCoordinate(x - from.x - across * at) + 0,
      y: toCoordinate(y - from.y - down * at) + 0,
    };
  });
}

/** What the points hold on to. It stays when an automatic end changes to another side. */
function anchorageOf(end: ConnectorEnd, get: Lookup, rectOf: (target: BoardObject) => Rect): Point {
  const target = end.object === null ? undefined : get(end.object);
  if (target === undefined || target.kind === 'connector' || end.anchor !== null) {
    const [contact = end] = contactsOf(end, get, rectOf);
    return contact;
  }
  return placeOf({ ...rectOf(target), ...turnOf(target) }, { x: 0.5, y: 0.5 });
}
