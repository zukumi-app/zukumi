import {
  changedObject,
  kinds,
  keysOf,
  orderBetween,
  planRoom,
  roomDistance,
  roomOperations,
  without,
  type BoardObject,
  type ConnectorEnd,
  type DocumentView,
  type Id,
  type ObjectOf,
  type Operation,
  type OwnText,
  type Point,
  type Rect,
  type RoomPlan,
} from '@zukumi/model';
import { GAP } from '../arrange/follow.ts';
import { templateLike } from '../assembled.ts';
import { nearestShare } from '../connectors/caption-moves.ts';
import { courseOf } from '../connectors/way.ts';
import type { ObjectTemplate } from '../contract.ts';
import { centerOf, rounded, type Size } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { captionsSplit, type Cut } from './captions.ts';
import { createObject, startSizeOf, topOrder } from './commands.ts';
import { lookOf } from './following.ts';
import { placesOnLine, wayThrough } from './line-points.ts';
import { canSplit, isStep } from './splitting.ts';

type Connector = ObjectOf<'connector'>;

export interface Step {
  readonly object: Id;
  readonly middle: Point;
  /** Where it lies on the way of the connector. */
  readonly cut: Cut;
}
const IN_THE_MIDDLE: Cut = { at: 0.5, from: 0.5, to: 0.5 };

export interface Split {
  readonly operations: Operation[];
  readonly texts: readonly OwnText[];
}
const WHOLE: Split = { operations: [], texts: [] };

/**
 * The connector ends at the step, and another one that looks the same leads on from there. What is
 * written on it goes with the part it stands on. `moved` are ends that change their place meanwhile.
 */
export function splitOperations(
  scene: SceneView,
  connector: Id,
  { object, middle, cut }: Step,
  {
    newId,
    moved = {},
  }: {
    readonly newId: () => Id;
    readonly moved?: Partial<Pick<Connector['props'], 'start' | 'end'>>;
  },
): Split {
  const entry = scene.get(connector);
  if (entry === undefined || !canSplit(entry.object)) return WHOLE;
  const { props } = entry.object;
  const at: ConnectorEnd = { object, anchor: null, x: rounded(middle.x), y: rounded(middle.y) };
  const id = newId();
  const { before, behind, texts } = captionsSplit(entry.object, cut, id);
  const look = withoutCaptions(entry.object);
  const ends = { start: moved.start ?? props.start, end: moved.end ?? props.end };
  const [pointsBefore, pointsBehind] = pointsSplit(entry.object, entry.way, cut, scene);
  const half = changedObject(entry.object, { start: at, end: ends.end });
  const rest = {
    ...{ start: at, end: ends.end, groups: props.groups },
    ...wayThrough(half, pointsBehind, scene),
  };
  const { operation } = createObject(
    { ...look, props: { ...look.props, ...rest, ...behind } },
    id,
    { x: 0, y: 0 },
    orderAbove(scene, entry),
  );
  const first: Operation = {
    op: 'set',
    object: connector,
    props: {
      ...{ ...moved, end: at, ...before },
      ...wayThrough(changedObject(entry.object, { ...ends, end: at }), pointsBefore, scene),
    },
  };
  return { operations: [first, operation], texts };
}

/** The points of a line on both sides of what lies on it now. */
function pointsSplit(
  connector: Connector,
  way: SceneObject['way'],
  { from, to }: Cut,
  scene: SceneView,
): [before: Point[], behind: Point[]] {
  const places = placesOnLine(connector, scene);
  if (places.length === 0) return [[], []];
  const course = courseOf(way);
  const shares = places.map((place) => ({ place, at: nearestShare(course, place) }));
  return [
    shares.flatMap(({ place, at }) => (at < from ? place : [])),
    shares.flatMap(({ place, at }) => (at > to ? place : [])),
  ];
}

function isCaption(name: string): name is `captions/${string}` {
  return name.startsWith('captions/');
}

/** With the one text every connector has, in its usual place. */
function withoutCaptions(connector: Connector): ObjectTemplate<'connector'> {
  const { textPlace } = kinds.connector.defaults();
  const { kind, props } = templateLike(connector);
  const captions = keysOf(props).filter(isCaption);
  return { kind, props: { ...without(props, ...captions), textPlace } };
}

function orderAbove(scene: SceneView, { layer, object }: SceneObject): string {
  const { order } = object.props;
  const above = scene.layers.slice(layer + 1).find(({ object: { props } }) => props.order > order);
  return orderBetween(order, above?.object.props.order ?? null);
}

export interface StepInput {
  readonly scene: SceneView;
  readonly document: DocumentView;
  /** For a connector between objects that cannot be repeated. */
  readonly template: ObjectTemplate;
  /** Then the step has to be something else, because nobody else would see what it leads to. */
  readonly hidesNotes: boolean;
  /** Whether the server would refuse to change the object. */
  readonly isFixed: (object: BoardObject) => boolean;
  readonly newId: () => Id;
}

/**
 * A new object in the middle of a connector, like the one it comes from. What lies behind it makes
 * room if there is too little. Null if the connector has to stay whole.
 */
export function insertStep(connector: Id, input: StepInput): (Step & Split) | null {
  const { scene, document, template, hidesNotes, newId } = input;
  const entry = scene.get(connector);
  if (entry === undefined || !canSplit(entry.object)) return null;
  const { start, end } = entry.object.props;
  const like = [start, end]
    .flatMap(({ object }) => (object === null ? [] : (scene.get(object)?.object ?? [])))
    .find(({ kind }) => isStep(kind) && !(hidesNotes && kind === 'note'));
  const look = like === undefined ? template : lookOf(like);
  const size = startSizeOf(look);

  const gap = gapBetween(endOf(scene, start), endOf(scene, end));
  const { plan, distance } = roomFor(gap, size, connector, input);
  const room = roomOperations(plan, distance, document);
  const middle = middleOf(gap, distance);
  const object = newId();
  const corner = {
    x: rounded(middle.x - size.width / 2),
    y: rounded(middle.y - size.height / 2),
  };
  const { operation } = createObject(look, object, corner, topOrder(scene));
  const isOwn = (change: Operation): boolean => change.object === connector;
  // Only its free ends can move, and the step takes the place of one of them.
  const moved = room.find((change) => change.op === 'set' && isOwn(change));
  const ends = moved?.op === 'set' ? moved.props : {};
  const step = { object, middle, cut: IN_THE_MIDDLE };
  const split = splitOperations(scene, connector, step, { newId, moved: ends });
  return {
    ...step,
    texts: split.texts,
    operations: [...room.filter((change) => !isOwn(change)), operation, ...split.operations],
  };
}

interface End {
  readonly object: Id | null;
  readonly rect: Rect;
}

function endOf(scene: SceneView, { object, x, y }: ConnectorEnd): End {
  const rect = object === null ? undefined : scene.get(object)?.rect;
  return { object, rect: rect ?? { x, y, width: 0, height: 0 } };
}

/** The room between two ends, along the axis on which they are further apart. */
interface Gap {
  readonly axis: 'x' | 'y';
  /** The left or upper end. */
  readonly before: End;
  readonly after: End;
  readonly from: number;
  /** Negative if they overlap. */
  readonly length: number;
}

function gapBetween(one: End, other: End): Gap {
  const [x, y] = [gapAlong('x', one, other), gapAlong('y', one, other)];
  return x.length >= y.length ? x : y;
}

function gapAlong(axis: 'x' | 'y', one: End, other: End): Gap {
  const isInOrder = centerOf(one.rect)[axis] <= centerOf(other.rect)[axis];
  const [before, after] = isInOrder ? [one, other] : [other, one];
  const from = before.rect[axis] + (axis === 'x' ? before.rect.width : before.rect.height);
  return { axis, before, after, from, length: after.rect[axis] - from };
}

/** How the end behind the gap makes room for a step with the usual distance on both sides. */
function roomFor(
  { axis, before, after, from, length }: Gap,
  { width, height }: Size,
  connector: Id,
  { scene, document, isFixed }: StepInput,
): { readonly plan: RoomPlan; readonly distance: number } {
  const between = (centerOf(before.rect)[axis] + centerOf(after.rect)[axis]) / 2;
  const plan = planRoom({
    objects: document,
    rectOf: ({ id }) => scene.get(id)?.rect ?? { x: 0, y: 0, width: 0, height: 0 },
    axis,
    line: length > 0 ? from + length / 2 : between,
    isFixed,
  });
  const moves = ({ object }: End): boolean =>
    object === null ? plan.ends.has(connector) : plan.moved.has(object);
  const missing = Math.max(0, (axis === 'x' ? width : height) + 2 * GAP - length);
  // Moving everything else would not help.
  const isOfUse = moves(after) && (before.object === null || !moves(before));
  return { plan, distance: isOfUse ? roomDistance(plan, missing) : 0 };
}

function middleOf({ axis, before, after, from, length }: Gap, distance: number): Point {
  const along = from + (length + distance) / 2;
  const [one, other] = [centerOf(before.rect), centerOf(after.rect)];
  return axis === 'x'
    ? { x: along, y: (one.y + other.y) / 2 }
    : { x: (one.x + other.x) / 2, y: along };
}
