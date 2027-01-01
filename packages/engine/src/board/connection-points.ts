import type { Id, Point, Side } from '@zukumi/model';
import { canConnect, placeBeside, SIDES } from '../kinds/connecting.ts';
import type { SceneObject } from '../scene/scene-object.ts';

/** CSS pixels. */
const POINT_DISTANCE = 20;
const SMALLEST_OBJECT = 24;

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
