import { tokens } from '@zukumi/design';
import type { Id, Point, Rect } from '../base.ts';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { toCoordinate } from '../kinds/definition.ts';
import { kindDefinition } from '../kinds/index.ts';
import { changedObject, objectSize, type BoardObject, type ObjectOf } from '../objects.ts';
import { plainText } from '../rich-text.ts';
import { connectionPoints, sides, type Side } from './shape-paths.ts';
import { outerRectOf, placeOf, type TurnedRect } from './transform.ts';

export type Lookup = (id: Id) => BoardObject | undefined;
/** Height of content the caller has measured. Without it an estimate has to do. */
export type MeasuredHeight = (id: Id) => number | undefined;

/** Where a connector touches an object, or simply ends. */
export interface Contact extends Point {
  /** Side of the object as it lies on the board, `null` without an object. */
  readonly side: Side | null;
}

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
  { props: { start, end } }: ObjectOf<'connector'>,
  get: Lookup,
  height: MeasuredHeight = unmeasured,
): { start: Contact; end: Contact } {
  const starts = contactsOf(start, get, height);
  const ends = contactsOf(end, get, height);
  const pairs = starts.flatMap((from) => ends.map((to) => ({ start: from, end: to })));
  const isLoop = start.object !== null && start.object === end.object;
  const useful = isLoop ? pairs.filter((pair) => pair.start.side !== pair.end.side) : pairs;
  const [first, ...others] = useful.length > 0 ? useful : pairs;
  if (first === undefined) throw new Error('Every end has at least one place');
  return others.reduce((best, pair) => (lengthOf(pair) < lengthOf(best) ? pair : best), first);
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

function contactsOf(
  { object: id, anchor, x, y }: ConnectorEnd,
  get: Lookup,
  height: MeasuredHeight,
): Contact[] {
  const target = id === null ? undefined : get(id);
  if (target === undefined || target.kind === 'connector') return [{ x, y, side: null }];
  const box = boxOf(target, height);
  // Some kinds are higher than they were made, because of what is written in them.
  const rect = { ...box, height: height(target.id) ?? box.height, ...turnOf(target) };
  if (anchor !== null) return [contactAt(rect, anchor, nearestSide(anchor))];
  const middles = middlesOf(target, rect);
  return sides.map((side) => contactAt(rect, middles[side], side));
}

function contactAt(rect: TurnedRect, share: Point, side: Side): Contact {
  const quarters = Math.round(rect.rotation / 90);
  const turned = sides[(sides.indexOf(side) + quarters) % sides.length] ?? side;
  return { ...placeOf(rect, share), side: turned };
}

/** Middle of each side on the outline, as shares of width and height. */
function middlesOf(target: BoardObject, { width, height }: Rect): Readonly<Record<Side, Point>> {
  // Anything else is a box. Measuring it would fail for one without any size, like an empty table.
  if (target.kind !== 'shape') return middlesOfBox;
  const points = connectionPoints(target.props.variant, width, height);
  const share = ({ x, y }: Point): Point => ({ x: x / width, y: y / height });
  return {
    top: share(points.top),
    right: share(points.right),
    bottom: share(points.bottom),
    left: share(points.left),
  };
}

const middlesOfBox: Readonly<Record<Side, Point>> = {
  top: { x: 0.5, y: 0 },
  right: { x: 1, y: 0.5 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
};

function nearestSide({ x, y }: Point): Side {
  const distances = { top: y, right: 1 - x, bottom: 1 - y, left: x };
  return sides.reduce((best, side) => (distances[side] < distances[best] ? side : best));
}

function boxOf(object: BoardObject, height: MeasuredHeight): Rect {
  const { x, y } = object.props;
  const size = objectSize(object);
  if (size.height !== 'content') return { x, y, width: size.width, height: size.height };
  return { x, y, width: size.width, height: height(object.id) ?? estimatedHeight(object) };
}

/** As if no line had to be broken. */
function estimatedHeight({ props, texts }: BoardObject): number {
  const lines =
    texts['text'] === undefined ? 1 : plainText(texts['text'].content).split('\n').length;
  return 'fontSize' in props ? lines * Math.round(props.fontSize * lineHeight) : 0;
}

function turnOf({ kind, props }: BoardObject): Pick<TurnedRect, 'rotation' | 'turnsAround'> {
  return {
    rotation: 'rotation' in props ? props.rotation : 0,
    turnsAround: kindDefinition(kind).abilities.turnsAround ?? 'center',
  };
}

function rectBetween(a: Point, b: Point): Rect {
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
