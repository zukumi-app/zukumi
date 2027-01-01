import {
  withoutAssignees,
  type BoardObject,
  type CreateOperation,
  type Id,
  type Point,
  type Side,
} from '@zukumi/model';
import { followingPlace } from '../arrange/follow.ts';
import { templateLike } from '../assembled.ts';
import type { ObjectTemplate } from '../contract.ts';
import { centerOf, rounded } from '../geometry.ts';
import { oppositeOf } from '../kinds/connecting.ts';
import type { SceneView } from '../scene/open-scene.ts';
import { takenPlaces } from '../scene/placement.ts';
import type { SceneObject } from '../scene/scene-object.ts';
import { createObject } from './commands.ts';
import { type ConnectorTemplate, endAt, saved } from './linking.ts';

export interface Following {
  /** The new object first, then the connector to it. */
  readonly operations: readonly [CreateOperation, CreateOperation];
  readonly object: Id;
}

/** An equal object without text next to another one, connected with it. Null for other kinds. */
export function followingObject(
  scene: SceneView,
  from: SceneObject,
  side: Side,
  {
    template,
    newId,
    orders,
  }: {
    /** Of the connector between both. */
    readonly template: ConnectorTemplate;
    readonly newId: () => Id;
    readonly orders: readonly [string, string];
  },
): Following | null {
  const { object } = from;
  if (object.kind !== 'note' && object.kind !== 'shape') return null;
  const by = wayToFollowing(scene, from, side);
  const corner = { x: rounded(object.props.x + by.x), y: rounded(object.props.y + by.y) };
  const id = newId();
  const { operation } = createObject(lookOf(object), id, corner, orders[0]);
  const end = endAt(from, oppositeOf[side]);
  const connector: ConnectorTemplate = {
    ...template,
    props: {
      ...template.props,
      start: endAt(from, side),
      end: { ...end, object: id, ...saved({ x: end.x + by.x, y: end.y + by.y }) },
    },
  };
  const link = createObject(connector, newId(), { x: 0, y: 0 }, orders[1]).operation;
  return { operations: [operation, link], object: id };
}

/** Where a following object of the same size would have its middle. */
export function middleOfFollowing(scene: SceneView, from: SceneObject, side: Side): Point {
  const by = wayToFollowing(scene, from, side);
  const { x, y } = centerOf(from.rect);
  return { x: x + by.x, y: y + by.y };
}

function wayToFollowing(scene: SceneView, { object, rect }: SceneObject, side: Side): Point {
  const branches = takenPlaces(connectedWith(scene, object.id));
  const place = followingPlace(rect, side, takenPlaces(scene.layers), branches);
  return { x: place.x - rect.x, y: place.y - rect.y };
}

function connectedWith(scene: SceneView, id: Id): SceneObject[] {
  return scene.connectorsAt(new Set([id])).flatMap(({ object }) => {
    if (object.kind !== 'connector') return [];
    const { start, end } = object.props;
    const other = start.object === id ? end.object : start.object;
    return other === null || other === id ? [] : (scene.get(other) ?? []);
  });
}

/** The same look for another object, which nobody is in charge of yet. */
export function lookOf(object: BoardObject): ObjectTemplate {
  if (object.kind === 'hidden_sheet') throw new RangeError('Only the server creates this kind');
  const look = withoutAssignees(templateLike(object));
  if ('assignee' in look.props) delete look.props.assignee;
  return look;
}
