import { tokens } from '@zukumi/design';
import type { Id, Point, Rect } from '../base.ts';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { toCoordinate } from '../kinds/definition.ts';
import { kindDefinition } from '../kinds/index.ts';
import { changedObject, objectSize, type BoardObject, type ObjectOf } from '../objects.ts';
import { plainText } from '../rich-text.ts';
import { contactsOf, turnOf, type Contact, type Lookup } from './contacts.ts';
import { linePointsAt, linePointsFreed, type FreedEnds } from './line-points.ts';
import { outerRectOf, type TurnedRect } from './transform.ts';

export type { Contact, Lookup } from './contacts.ts';

/** Height of content the caller has measured. Without it an estimate has to do. */
export type MeasuredHeight = (id: Id) => number | undefined;

const { lineHeight } = tokens.typography.board;
const unmeasured: MeasuredHeight = () => undefined;

/** Place and size before turning. For connectors the area between their ends. */
export function objectRect(
  object: BoardObject,
  get: Lookup,
  height: MeasuredHeight = unmeasured,
): Rect {
  if (object.kind === 'connector') {
    const { start, end } = connectorEnds(object, get, height);
    return rectBetween(start, end);
  }
  return boxOf(object, height);
}

export function turnedRect(
  object: BoardObject,
  get: Lookup,
  height: MeasuredHeight = unmeasured,
): TurnedRect {
  return { ...objectRect(object, get, height), ...turnOf(object) };
}

/** Smallest upright rectangle around the object as it lies on the board. */
export function outerRect(
  object: BoardObject,
  get: Lookup,
  height: MeasuredHeight = unmeasured,
): Rect {
  return outerRectOf(turnedRect(object, get, height));
}

/** Where both ends lie now. Ends without a chosen place take the sides closest to each other. */
export function connectorEnds(
  connector: ObjectOf<'connector'>,
  get: Lookup,
  height: MeasuredHeight = unmeasured,
): { start: Contact; end: Contact } {
  return connectorEndsAt(connector, get, (target) => boxOf(target, height));
}

/** The same for objects that lie elsewhere or are larger than what they consist of says. */
export function connectorEndsAt(
  connector: ObjectOf<'connector'>,
  get: Lookup,
  rectOf: (target: BoardObject) => Rect,
): { start: Contact; end: Contact } {
  const { start, end } = connector.props;
  const starts = contactsOf(start, get, rectOf);
  const ends = contactsOf(end, get, rectOf);
  const points = linePointsAt(connector, get, rectOf);
  const [next, before] = [points[0], points.at(-1)];
  if (next !== undefined && before !== undefined) {
    return { start: closestTo(next, starts), end: closestTo(before, ends) };
  }
  const pairs = starts.flatMap((from) => ends.map((to) => ({ start: from, end: to })));
  const isLoop = start.object !== null && start.object === end.object;
  const useful = isLoop ? pairs.filter((pair) => pair.start.side !== pair.end.side) : pairs;
  const [first, ...others] = useful.length > 0 ? useful : pairs;
  if (first === undefined) throw new Error('Every end has at least one place');
  return others.reduce((best, pair) => (lengthOf(pair) < lengthOf(best) ? pair : best), first);
}

function closestTo(point: Point, contacts: readonly Contact[]): Contact {
  const [first, ...others] = contacts;
  if (first === undefined) throw new Error('Every end has at least one place');
  const wayOf = (start: Point): number => lengthOf({ start, end: point });
  return others.reduce((best, each) => (wayOf(each) < wayOf(best) ? each : best), first);
}

/** What to save so that the points of a connector stay while its ends let go of their objects. */
export function pointsWithoutObjects(
  connector: ObjectOf<'connector'>,
  freed: FreedEnds,
  get: Lookup,
  height: MeasuredHeight = unmeasured,
): Pick<ObjectOf<'connector'>['props'], 'points'> | null {
  const points = linePointsFreed(connector, freed, get, (target) => boxOf(target, height));
  return points === null ? null : { points };
}

/** What gives an object its place: connectors have their ends, all others a corner. */
export type PlaceProps = Readonly<{
  x?: number;
  y?: number;
  start?: ConnectorEnd;
  end?: ConnectorEnd;
}>;

/** The object at another place. */
export function withPlace(object: BoardObject, { x, y, start, end }: PlaceProps): BoardObject {
  if (object.kind === 'connector') {
    return changedObject(object, {
      ...(start !== undefined && { start }),
      ...(end !== undefined && { end }),
    });
  }
  return changedObject(object, { ...(x !== undefined && { x }), ...(y !== undefined && { y }) });
}

/** Properties to set so that the object lies elsewhere. Fixed ends of connectors stay. */
export function movedBy(object: BoardObject, by: Point): PlaceProps {
  const moved = <P extends Point>(place: P): P => ({
    ...place,
    x: toCoordinate(place.x + by.x),
    y: toCoordinate(place.y + by.y),
  });
  if (object.kind !== 'connector') {
    const { x, y } = object.props;
    return moved({ x, y });
  }
  const { start, end } = object.props;
  return {
    ...(start.object === null && { start: moved(start) }),
    ...(end.object === null && { end: moved(end) }),
  };
}

function boxOf(object: BoardObject, height: MeasuredHeight): Rect {
  const { x, y } = object.props;
  const { width, height: made } = objectSize(object);
  // What holds others is as high as it was made, while a measured height may be from before a change.
  if (made !== 'content' && kindDefinition(object.kind).abilities.holds === 'any') {
    return { x, y, width, height: made };
  }
  // Some kinds are higher than they were made, because of what is written in them.
  const otherwise = made === 'content' ? estimatedHeight(object) : made;
  return { x, y, width, height: height(object.id) ?? otherwise };
}

/** As if no line had to be broken. */
function estimatedHeight({ props, texts }: BoardObject): number {
  const lines =
    texts['text'] === undefined ? 1 : plainText(texts['text'].content).split('\n').length;
  return 'fontSize' in props ? lines * Math.round(props.fontSize * lineHeight) : 0;
}

/** The rectangle between two opposite corners, in any order. */
export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

function lengthOf({ start, end }: { start: Point; end: Point }): number {
  return Math.hypot(end.x - start.x, end.y - start.y);
}
