import {
  captionField,
  captionFieldsOf,
  captionLookOf,
  captionProperty,
  captionsOf,
  emptyTextField,
  mostCaptions,
  placeOfCaption,
  withoutCaption,
  type CaptionPlace,
  type ConnectorProps,
  type Id,
  type ObjectOf,
  type Operation,
  type OwnText,
  type Point,
} from '@zukumi/model';
import { BESIDE_GAP, captionMoved, nearestShare, placedFrom } from '../connectors/caption-moves.ts';
import { captionBox, headingAt, nearLine } from '../connectors/captions.ts';
import { courseOf } from '../connectors/way.ts';
import { centerOf, clamp, rounded, type Size } from '../geometry.ts';
import type { PlacedCaption } from '../kinds/connector.ts';
import type { Way } from '../kinds/kind-view.ts';
import type { SceneObject } from '../scene/scene-object.ts';

type Connector = ObjectOf<'connector'>;

/** CSS pixels from which a text jumps onto the line. */
const SNAP = 14;

export interface ChosenCaption {
  readonly object: Id;
  readonly caption: string;
}

/**
 * The connector with room for another text, which only counts with its first character. Null if it
 * has as many as it can have.
 */
export function withCaption(
  connector: Connector,
  at: number,
  id: Id,
): { readonly object: Connector; readonly field: string } | null {
  if (!canTakeCaption(connector.props)) return null;
  const place: CaptionPlace = { at, offset: 0 };
  const props = { ...connector.props, [`captions/${id}`]: place };
  return { object: { ...connector, props }, field: captionField(id) };
}

function canTakeCaption(props: ConnectorProps): boolean {
  return captionFieldsOf(props).length <= mostCaptions;
}

/** The share of the way that is closest to a point. */
export function shareNear({ way }: SceneObject, point: Point): number {
  return nearestShare(courseOf(way), point);
}

/** The middle of the widest gap between the texts and the ends, the first one of equal gaps. */
export function freeShare(connector: Connector): number {
  const places = [0, ...captionsOf(connector).map(({ at }) => at), 1];
  let [widest, middle] = [0, 0.5];
  for (const [index, end] of places.slice(1).entries()) {
    const start = places[index] ?? 0;
    // Shares are rounded, so equal gaps differ a little.
    if (end - start <= widest + 1e-5) continue;
    [widest, middle] = [end - start, (start + end) / 2];
  }
  return middle;
}

export interface CaptionDrag {
  /** The place before the drag. */
  readonly start: CaptionPlace;
  readonly by: Point;
  /** Keeps off the line. */
  readonly isExact: boolean;
  readonly zoom: number;
}

type CaptionPlaces = Readonly<{
  textPlace?: CaptionPlace;
  [caption: `captions/${string}`]: CaptionPlace;
}>;

/** What to set for a text that is dragged. Nothing if the connector does not have it any more. */
export function captionDragged(
  { object, way }: SceneObject,
  { field, box }: PlacedCaption,
  { start, by, isExact, zoom }: CaptionDrag,
): CaptionPlaces {
  const property = captionProperty(field);
  const from = object.kind === 'connector' ? placeOfCaption(object.props, field) : null;
  if (object.kind !== 'connector' || property === null || from === null) return {};
  const course = courseOf(way);
  const look = { size: box, direction: captionLookOf(object.props, field).textDirection };
  const { x, y } = centerOf(captionBox(course, start, look));
  const to = { x: x + by.x, y: y + by.y };
  const next = captionMoved(course, look, { from, to, snap: isExact ? 0 : SNAP / zoom });
  const place = { ...next, offset: rounded(next.offset) };
  return property === 'textPlace' ? { textPlace: place } : { [property]: place };
}

/**
 * A text moved by the keyboard. Keys that point rather along the line move it along, the others away
 * from the line and back onto it.
 */
export function captionNudged({ object, way }: SceneObject, field: string, by: Point): Operation[] {
  const property = captionProperty(field);
  if (object.kind !== 'connector' || property === null) return [];
  const place = placeOfCaption(object.props, field);
  if (place === null) return [];
  const course = courseOf(way);
  const heading = headingAt(course, place.at * course.length);
  const isLevel = Math.abs(heading.x) >= Math.abs(heading.y);
  const sign = Math.sign(isLevel ? heading.x : heading.y);
  const [along, across] = isLevel ? [by.x * sign, by.y * sign] : [by.y * sign, -by.x * sign];
  const at = course.length === 0 ? place.at : shareOf(place.at + along / course.length);
  const offset = across === 0 ? place.offset : steppedAcross(place.offset, across);
  if (at === place.at && offset === place.offset) return [];
  const { textDirection } = captionLookOf(object.props, field);
  const next = placedFrom(place, { at, offset }, textDirection);
  return [{ op: 'set', object: object.id, props: { [property]: next } }];
}

/** The first step leads off the line, and the last one back onto it. */
function steppedAcross(offset: number, by: number): number {
  if (offset === 0) return Math.sign(by) * BESIDE_GAP;
  const next = nearLine(rounded(nearLine(offset) + by));
  return Math.sign(next) !== Math.sign(offset) || Math.abs(next) < BESIDE_GAP ? 0 : next;
}

/** Takes a text away. The one every connector has stays, with nothing in it. */
export function captionRemoval(
  { id, props }: Connector,
  field: string,
): { readonly operations: Operation[]; readonly texts: OwnText[] } {
  const changed = withoutCaption(props, field);
  const operations: Operation[] =
    Object.keys(changed).length === 0 ? [] : [{ op: 'set', object: id, props: changed }];
  const { content } = emptyTextField(id);
  return { operations, texts: field === 'text' ? [{ object: id, field, content }] : [] };
}

/** Shares of the way: its middle, and where the object lies that cuts it in two. */
export interface Cut {
  readonly at: number;
  readonly from: number;
  readonly to: number;
}

/** Where an object of this size cuts the way of a connector if its middle is at a point. */
export function cutBy(way: Way, middle: Point, { width, height }: Size): Cut {
  const course = courseOf(way);
  const at = nearestShare(course, middle);
  if (course.length === 0) return { at, from: at, to: at };
  const { x, y } = headingAt(course, at * course.length);
  const reach = Math.min(width / 2 / Math.abs(x), height / 2 / Math.abs(y)) / course.length;
  return { at, from: at - reach, to: at + reach };
}

/** What goes with each part of a connector that is cut in two. */
export interface SplitCaptions {
  /** To set on the part before the cut. */
  readonly before: Readonly<Record<string, CaptionPlace | null>>;
  /** For the new part behind it. */
  readonly behind: Readonly<Record<string, CaptionPlace>>;
  readonly texts: readonly OwnText[];
}

/**
 * Every text goes with the part its point lies on, at the same place of what is left of it. One that
 * would lie below the object stands in the middle instead.
 */
export function captionsSplit(connector: Connector, cut: Cut, behind: Id): SplitCaptions {
  const before: Record<string, CaptionPlace | null> = {};
  const moved: Record<string, CaptionPlace> = {};
  const texts: OwnText[] = [];
  for (const { field, ...place } of captionsOf(connector)) {
    const property = captionProperty(field);
    const content = connector.texts[field]?.content;
    if (property === null || content === undefined) continue;
    const { at } = place;
    if (at <= cut.at) {
      before[property] = { ...place, at: at < cut.from ? shareOf(at / cut.from) : 0.5 };
      continue;
    }
    const share = at > cut.to ? shareOf((at - cut.to) / (1 - cut.to)) : 0.5;
    moved[property] = { ...place, at: share };
    Object.assign(before, withoutCaption(connector.props, field));
    texts.push({ object: behind, field, content }, ...captionRemoval(connector, field).texts);
  }
  return { before, behind: moved, texts };
}

function shareOf(value: number): number {
  return clamp(Math.round(value * 1e6) / 1e6, 0, 1);
}
