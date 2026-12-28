import type { Id, Point } from './base.ts';
import type { DocumentView } from './client/index.ts';
import {
  movedBy,
  outerRect,
  withPlace,
  type MeasuredHeight,
  type PlaceProps,
} from './geometry/object-geometry.ts';
import { toLength } from './kinds/definition.ts';
import { lanesOf, type Lane, type LanesProps } from './kinds/lanes.ts';
import { withContent } from './layers.ts';
import { changedObject, type BoardObject, type ObjectOf } from './objects.ts';

type Lanes = ObjectOf<'lanes'>;

/** Narrower ones could no longer be told apart. */
export const leastLaneSize = 40;
/** Leaves room for something behind the titles. */
export const leastLaneLength = 240;

export type LanesChange = Readonly<
  Partial<Pick<LanesProps, 'direction' | 'length'>> & Record<`lanes/${string}`, Lane | null>
>;

/** What changes for one object when lanes do: for the lanes themselves or for something in them. */
export type LanesStep = LanesChange & PlaceProps;

/** The object after its part of a change of lanes. */
export function withLanesStep(object: BoardObject, step: LanesStep): BoardObject {
  return object.kind === 'lanes' ? changedObject(object, step) : withPlace(object, step);
}

export interface LanePlace {
  readonly id: Id;
  /** Across the lanes, from the corner of the whole object. */
  readonly start: number;
  readonly size: number;
}

export function lanePlaces(props: LanesProps): LanePlace[] {
  let start = 0;
  return lanesOf(props).map(({ id, value: { size } }) => {
    const place = { id, start, size };
    start += size;
    return place;
  });
}

/** The lane an object lies in, by its middle. Beyond the ends the nearest one counts. */
export function laneOf(
  object: BoardObject,
  { props }: Lanes,
  objects: DocumentView,
  height?: MeasuredHeight,
): Id | null {
  const rect = outerRect(object, (id) => objects.get(id), height);
  const middle =
    props.direction === 'rows'
      ? rect.y + rect.height / 2 - props.y
      : rect.x + rect.width / 2 - props.x;
  const places = lanePlaces(props);
  const found = places.findLast(({ start }) => start <= middle) ?? places[0];
  return found?.id ?? null;
}

/**
 * More room at the bottom for something that ends at this height: in its row, or in all columns. Less
 * than asked for if they are as long as they can be.
 */
export function roomBelow({ props }: Lanes, bottom: number, by: number): LanesChange {
  if (props.direction === 'columns') return { length: toLength(props.length + by) };
  // What ends with a row does not reach into the next one.
  const row = lanePlaces(props).findLastIndex(({ start }) => props.y + start < bottom - 0.5);
  const lane = lanesOf(props)[Math.max(0, row)];
  if (lane === undefined) return {};
  return { [`lanes/${lane.id}`]: { ...lane.value, size: toLength(lane.value.size + by) } };
}

/**
 * Properties to set for a change of the lanes, by object. What lies in a lane moves along with it,
 * and what lies in a removed one stays where it is. Which objects the lanes hold afterwards is a
 * question of its own.
 */
export function lanesChange(
  lanes: Lanes,
  change: LanesChange,
  objects: DocumentView,
  height?: MeasuredHeight,
): Map<Id, LanesStep> {
  const after = new Map(
    lanePlaces({ ...lanes.props, ...change }).map(({ id, start }) => [id, start]),
  );
  const changes = new Map<Id, LanesStep>([[lanes.id, change]]);
  const content = contentByLane(lanes, objects, height);
  for (const { id, start } of lanePlaces(lanes.props)) {
    const by = (after.get(id) ?? start) - start;
    if (by === 0) continue;
    for (const held of withContent(content.get(id) ?? [], objects)) {
      const object = objects.get(held);
      const moved = object === undefined ? {} : movedBy(object, acrossLanes(lanes.props, by));
      if (Object.keys(moved).length > 0) changes.set(held, moved);
    }
  }
  return changes;
}

function acrossLanes({ direction }: LanesProps, by: number): Point {
  return direction === 'rows' ? { x: 0, y: by } : { x: by, y: 0 };
}

function contentByLane(
  lanes: Lanes,
  objects: DocumentView,
  height: MeasuredHeight | undefined,
): Map<Id | null, Id[]> {
  const content = new Map<Id | null, Id[]>();
  for (const id of objects.ids()) {
    const object = objects.get(id);
    if (object?.props.parent !== lanes.id) continue;
    const lane = laneOf(object, lanes, objects, height);
    content.set(lane, [...(content.get(lane) ?? []), id]);
  }
  return content;
}
