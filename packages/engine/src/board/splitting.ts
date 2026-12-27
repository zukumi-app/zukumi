import type { BoardObject, Id, ObjectKind, ObjectOf, Point } from '@zukumi/model';
import { distanceToRoute } from '../connectors/route.ts';
import { contains, grow, type Size } from '../geometry.ts';
import type { SceneView } from '../scene/open-scene.ts';

type Connector = ObjectOf<'connector'>;

/** How far the middle of an object may lie beside a connector, as a share of its shorter side. */
const REACH = 0.25;

/** Whether an object of this kind can be a step between two others. */
export function isStep(kind: ObjectKind): kind is 'note' | 'shape' {
  return kind === 'note' || kind === 'shape';
}

/** What is protected stays whole, also for those who may change it. */
export function canSplit(object: BoardObject): object is BoardObject & Connector {
  return object.kind === 'connector' && !object.props.locked && !object.props.protected;
}

/** The topmost connector that an object would split if it lay around this point. */
export function connectorBelow(scene: SceneView, middle: Point, size: Size): Id | null {
  // There a note goes onto the stack.
  if (scene.objectAround(middle, ({ kind }) => kind === 'stack') !== null) return null;
  const reach = Math.min(size.width, size.height) * REACH;
  const found = scene.layers.findLast(
    ({ object, rect, way }) =>
      canSplit(object) &&
      contains(grow(rect, reach), middle) &&
      distanceToRoute(way, middle) <= reach,
  );
  return found?.object.id ?? null;
}
