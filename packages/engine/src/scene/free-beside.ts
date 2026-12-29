import type { Point } from '@zukumi/model';
import { encloses } from '../geometry.ts';
import { holdsAnything } from '../kinds/holding.ts';
import type { Scene } from './scene.ts';
import type { SceneObject } from './scene-object.ts';

/**
 * Whether a place beside an object is free, so that a press there can only mean what the object
 * shows there. Otherwise nobody could reach what lies there.
 */
export function isFreeBeside(
  scene: Pick<Scene, 'objectsAt'>,
  own: SceneObject,
  at: Point,
  reach: number,
): boolean {
  const found = scene.objectsAt(at, reach);
  // Where the object itself lies, nobody reaches what is below it.
  const above = found.slice(found.findIndex(({ object }) => object.id === own.object.id) + 1);
  return !above.some((entry) => isInTheWay(entry, own));
}

/** Ground for the object is not, nor what it holds. Connectors can be reached along their way. */
function isInTheWay({ object, rect }: SceneObject, own: SceneObject): boolean {
  if (holdsAnything(object) || object.kind === 'connector') return false;
  return object.props.parent !== own.object.id && !encloses(rect, own.rect);
}
