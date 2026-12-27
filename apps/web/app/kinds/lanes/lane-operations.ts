import type { ObjectTemplate } from '@zukumi/engine';
import {
  kinds,
  laneOf,
  lanePlaces,
  lanesChange,
  lanesOf,
  laneSize,
  laneTitleRoom,
  leastLaneLength,
  leastLaneSize,
  movedBy,
  newHolders,
  orderRun,
  outerRect,
  withContent,
  type BoardObject,
  type DocumentView,
  type Id,
  type LanesChange,
  type ObjectOf,
  type Operation,
  type Point,
} from '@zukumi/model';
import { moveObjects } from '../../selection/move';
import { rankBehind, rankMoved } from '../ranks';

type Lanes = ObjectOf<'lanes'>;

/** What the tool creates: empty lanes, named afterwards. */
export function lanesTemplate(lanes: readonly Id[]): ObjectTemplate<'lanes'> {
  const ranks = orderRun(null, null, lanes.length);
  const entries = lanes.map((id, index) => [
    `lanes/${id}`,
    { rank: ranks[index] ?? '', size: laneSize },
  ]);
  return { kind: 'lanes', props: { ...kinds.lanes.defaults(), ...Object.fromEntries(entries) } };
}

function hasRoomForLane(lanes: Lanes): boolean {
  return lanesOf(lanes.props).length < (kinds.lanes.collections.lanes?.most ?? 0);
}

/** Adds an empty lane behind another one. */
export function insertLane(lanes: Lanes, after: Id, id: Id, view: DocumentView): Operation[] {
  if (!hasRoomForLane(lanes)) return [];
  const rank = rankBehind(lanesOf(lanes.props), after);
  return changed(lanes, { [`lanes/${id}`]: { rank, size: laneSize } }, view);
}

/** Exchanges the place with the neighbour, together with what lies in both. */
export function moveLane(lanes: Lanes, id: Id, by: -1 | 1, view: DocumentView): Operation[] {
  const rank = rankMoved(lanesOf(lanes.props), id, by);
  const lane = lanes.props[`lanes/${id}`];
  if (rank === null || lane === undefined || lane === null) return [];
  return changed(lanes, { [`lanes/${id}`]: { ...lane, rank } }, view);
}

export function resizeLane(lanes: Lanes, id: Id, size: number, view: DocumentView): Operation[] {
  const lane = lanes.props[`lanes/${id}`];
  if (lane === undefined || lane === null) return [];
  const across = Math.max(leastLaneSize, Math.round(size));
  return changed(lanes, { [`lanes/${id}`]: { ...lane, size: across } }, view);
}

/** All lanes have the same length. What no longer fits becomes free. */
export function resizeLanes(lanes: Lanes, length: number, view: DocumentView): Operation[] {
  return changed(lanes, { length: Math.max(leastLaneLength, Math.round(length)) }, view);
}

/** What lies in it stays where it is. The last lane stays, all of them can be deleted together. */
export function removeLane(lanes: Lanes, id: Id, view: DocumentView): Operation[] {
  if (lanesOf(lanes.props).length <= 1) return [];
  return changed(lanes, { [`lanes/${id}`]: null }, view);
}

/** Puts an object at the same place in another lane, with everything it holds. */
export function toLane(object: Id, lanes: Lanes, lane: Id, view: DocumentView): Operation[] {
  const found = view.get(object);
  if (found === undefined) return [];
  const starts = new Map(lanePlaces(lanes.props).map(({ id, start }) => [id, start]));
  const from = starts.get(laneOf(found, lanes, view) ?? '');
  const to = starts.get(lane);
  if (from === undefined || to === undefined || from === to) return [];
  const content = [...withContent([object], view)].flatMap((id) => view.get(id) ?? []);
  return moveObjects(content, across(lanes, to - from));
}

function across({ props }: Lanes, by: number): Point {
  return props.direction === 'rows' ? { x: 0, y: by } : { x: by, y: 0 };
}

/** Rows become columns and the other way round. What lies in a lane stays in it, as far along as before. */
export function turnLanes(lanes: Lanes, view: DocumentView): Operation[] {
  const { direction: before, length, x, y } = lanes.props;
  const direction = before === 'rows' ? 'columns' : 'rows';
  const by = laneTitleRoom[direction] - laneTitleRoom[before];
  const changes = new Map<Id, LanesChange | Record<string, unknown>>([
    [lanes.id, { direction, length: Math.max(leastLaneLength, length + by) }],
  ]);
  for (const id of view.ids()) {
    const object = view.get(id);
    if (object?.props.parent !== lanes.id) continue;
    const rect = outerRect(object, (other) => view.get(other));
    const [right, down] = [rect.x + rect.width / 2 - x, rect.y + rect.height / 2 - y];
    const aside = down - right;
    const move =
      direction === 'columns' ? { x: aside, y: by - aside } : { x: aside + by, y: -aside };
    for (const held of withContent([id], view)) {
      const own = view.get(held);
      const moved = own === undefined ? {} : movedBy(own, move);
      if (Object.keys(moved).length > 0) changes.set(held, moved);
    }
  }
  return operationsFor(changes, view);
}

/** Changes lanes, and in the same step what lies in them moves along. */
function changed(lanes: Lanes, change: LanesChange, view: DocumentView): Operation[] {
  return operationsFor(lanesChange(lanes, change, view), view);
}

/** Sets properties by object, and what holds the objects afterwards. */
function operationsFor(
  changes: ReadonlyMap<Id, Readonly<Record<string, unknown>>>,
  view: DocumentView,
): Operation[] {
  const moved = new Map(
    [...changes].flatMap(([id, props]): [Id, BoardObject][] => {
      const object = view.get(id);
      if (object === undefined) return [];
      return [[id, { ...object, props: { ...object.props, ...props } } as BoardObject]];
    }),
  );
  return [
    ...[...changes].map(([object, props]): Operation => ({ op: 'set', object, props })),
    ...[...newHolders(moved, view)].map(([object, parent]): Operation => ({
      op: 'set',
      object,
      props: { parent },
    })),
  ];
}
