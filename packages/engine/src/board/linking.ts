import {
  connectorEnds,
  distanceToShape,
  isInTurnedRect,
  nearestOnShape,
  type BoardObject,
  type ConnectorEnd,
  type Id,
  type Point,
  type Side,
  type TurnedRect,
} from '@zukumi/model';
import type { ObjectTemplate } from '../contract.ts';
import {
  centerOf,
  clamp,
  closestTo,
  placesInSteps,
  transformed,
  untransformed,
} from '../geometry.ts';
import {
  anchorOf,
  canConnect,
  contactOf,
  outlineOf,
  placeBeside,
  SIDES,
} from '../kinds/connecting.ts';
import { holdsAnything } from '../kinds/holding.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene.ts';
import { createObject, rounded } from './commands.ts';

export type ConnectorTemplate = ObjectTemplate<'connector'>;

/** CSS pixels. */
const POINT_DISTANCE = 20;
const SMALLEST_OBJECT = 24;
const CONTACT_REACH = 14;
const EDGE_REACH = 10;
const SNAP = 5;
/** A small object has less of an edge, so that its middle can still be hit. */
const EDGE_SHARE = 0.25;

const CORNERS: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export interface ConnectionPoint {
  readonly object: Id;
  readonly side: Side;
  readonly at: Point;
}

/** Where connectors can be drawn from an object, as long as it is large enough on the screen. */
export function connectionPointsOf(entry: SceneObject, zoom: number): ConnectionPoint[] {
  const { object, box } = entry;
  if (!canConnect(object) || Math.min(box.width, box.height) * zoom < SMALLEST_OBJECT) return [];
  return SIDES.map((side) => ({
    object: object.id,
    side,
    at: placeBeside(entry, side, POINT_DISTANCE / zoom),
  }));
}

/** The end of a connector at an object. Without a chosen side it takes the closest one. */
export function endAt(entry: SceneObject, side: Side | null): ConnectorEnd {
  const { object, rect } = entry;
  if (side === null) return { object: object.id, anchor: null, ...saved(centerOf(rect)) };
  return { object: object.id, anchor: anchorOf(entry, side), ...saved(contactOf(entry, side)) };
}

export interface Aim {
  readonly zoom: number;
  /** Without snapping to the middle of a side or a corner. */
  readonly isExact: boolean;
}

/**
 * The end of a connector at a point: at this very place of an edge, somewhere at the object if it is
 * further inside, or free. An object it comes from is no target.
 */
export function endBelow(
  scene: SceneView,
  to: Point,
  from: Id | null,
  { zoom, isExact }: Aim,
): ConnectorEnd {
  const target = scene.layers.findLast(
    (entry) =>
      entry.object.id !== from &&
      canConnect(entry.object) &&
      scene.closedStackOf(entry.object) === null &&
      takes(entry, to, zoom),
  );
  if (target === undefined) return { object: null, anchor: null, ...saved(to) };
  const { distance, isInside } = edgeAt(target, to);
  const { width, height } = target.box;
  const isAllEdge = !isInside || holdsAnything(target.object);
  const reach = isAllEdge
    ? CONTACT_REACH
    : Math.min(CONTACT_REACH, EDGE_SHARE * Math.min(width, height) * zoom);
  if (distance * zoom > reach) return { object: target.object.id, anchor: null, ...saved(to) };
  return endAtEdge(target, to, isExact ? 0 : SNAP / zoom);
}

/**
 * The end of a connector at a point, seen from its other end. In steps, a free end only takes places
 * to which the line runs at a multiple of 45 degrees.
 */
export function endFrom(
  scene: SceneView,
  to: Point,
  other: ConnectorEnd,
  { isInSteps, ...aim }: Aim & { readonly isInSteps: boolean },
): ConnectorEnd {
  const end = endBelow(scene, to, other.object, aim);
  if (!isInSteps || end.object !== null) return end;
  const contacts = contactsOf(scene, other);
  // An end that finds its side by itself changes it on the way, and the line then begins elsewhere.
  const [first, ...others] = contacts.flatMap((contact) =>
    placesInSteps(contact, to).filter((place) => closestTo(place, contacts) === contact),
  );
  return first === undefined ? end : { ...end, ...saved(closestTo(to, [first, ...others])) };
}

/** Every place where the line may begin at this end. */
function contactsOf(scene: SceneView, end: ConnectorEnd): readonly [Point, ...Point[]] {
  const entry = end.object === null ? undefined : scene.get(end.object);
  if (entry === undefined) return [end];
  if (end.anchor !== null) return [placeOfAnchor(entry, end.anchor)];
  const [first, ...others] = SIDES;
  return [contactOf(entry, first), ...others.map((side) => contactOf(entry, side))];
}

function placeOfAnchor({ box, matrix }: SceneObject, { x, y }: Point): Point {
  return transformed(matrix, { x: x * box.width, y: y * box.height });
}

/** The end of a connector at the place of the edge that is closest to a point. */
export function endAtEdge(entry: SceneObject, to: Point, snap = 0): ConnectorEnd {
  const { object, box } = entry;
  const { width, height } = box;
  const { place } = edgeAt(entry, to);
  const corners = outlineOf(object) === 'rectangle' ? CORNERS : [];
  const close = [...SIDES.map((side) => anchorOf(entry, side)), ...corners].find(
    ({ x, y }) => Math.hypot(x * width - place.x, y * height - place.y) < snap,
  );
  const anchor = close ?? { x: shareOf(place.x, width), y: shareOf(place.y, height) };
  return { object: object.id, anchor, ...saved(placeOfAnchor(entry, anchor)) };
}

/** The closest place of the edge in the coordinates of the object. */
function edgeAt(
  { object, box, matrix }: SceneObject,
  to: Point,
): { readonly place: Point; readonly distance: number; readonly isInside: boolean } {
  const { width, height } = box;
  const point = untransformed(matrix, to);
  const place = nearestOnShape(outlineOf(object), width, height, point);
  return {
    place,
    distance: Math.hypot(place.x - point.x, place.y - point.y),
    isInside: distanceToShape(outlineOf(object), width, height, point) < 0,
  };
}

/** Fine enough for the largest objects. Something without any extent only has one place. */
function shareOf(place: number, length: number): number {
  return length === 0 ? 0 : clamp(Math.round((place / length) * 1e6) / 1e6, 0, 1);
}

/** Frames and lanes only take connectors at their edge, because most of them are meant for its content. */
function takes({ object, box }: SceneObject, point: Point, zoom: number): boolean {
  if (!isInTurnedRect(grown(box, CONTACT_REACH / zoom), point)) return false;
  return !holdsAnything(object) || !isInTurnedRect(grown(box, -EDGE_REACH / zoom), point);
}

function grown(box: TurnedRect, by: number): TurnedRect {
  const [width, height] = [box.width + 2 * by, box.height + 2 * by];
  return { ...box, x: box.x - by, y: box.y - by, width, height };
}

/** Ends without a chosen side also say where they touch now. It counts once the object is gone. */
export function connectorBetween(
  template: ConnectorTemplate,
  start: ConnectorEnd,
  end: ConnectorEnd,
  scene: SceneView,
): ConnectorTemplate {
  const connector = createObject(
    { ...template, props: { ...template.props, start, end } },
    '',
    { x: 0, y: 0 },
    '',
  ).object as Extract<BoardObject, { kind: 'connector' }>;
  const touching = connectorEnds(
    connector,
    (id) => scene.get(id)?.object,
    (id) => scene.get(id)?.box.height,
  );
  return {
    ...template,
    props: {
      ...template.props,
      start: { ...start, ...saved(touching.start) },
      end: { ...end, ...saved(touching.end) },
    },
  };
}

/** As precise as places are kept. */
export function saved({ x, y }: Point): Point {
  return { x: rounded(x), y: rounded(y) };
}
