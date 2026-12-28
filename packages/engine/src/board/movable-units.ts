import { hasPlaceFromOthers, type BoardObject, type Id } from '@zukumi/model';
import type { Layered } from '../arrange/layers.ts';
import { unitsOf, type Member, type Unit } from '../arrange/units.ts';
import type { Scene } from '../scene/scene.ts';
import type { SceneObject } from '../scene/scene-object.ts';

/** An object as arranging sees it. */
export interface Arrangeable extends Member, Layered {
  readonly object: BoardObject;
}

export type ArrangedScene = Pick<
  Scene,
  'get' | 'layers' | 'isAnchored' | 'isFixed' | 'isProtected'
>;

export function arrangeableOf({ object, rect }: SceneObject): Arrangeable {
  const { parent, groups, order } = object.props;
  return { id: object.id, object, rect, parent, groups, order };
}

/**
 * What can be put somewhere else. Connectors follow the objects at their ends, and what a stack, a
 * kanban board or a mind map holds follows that.
 */
export function movableUnits(
  selected: readonly Arrangeable[],
  scene: ArrangedScene,
  opened: number,
): Unit[] {
  const get = (id: Id): BoardObject | undefined => scene.get(id)?.object;
  return unitsOf(
    selected.filter(
      ({ object }) =>
        object.kind !== 'connector' &&
        !scene.isAnchored(object) &&
        !hasPlaceFromOthers(object, get),
    ),
    opened,
  );
}
