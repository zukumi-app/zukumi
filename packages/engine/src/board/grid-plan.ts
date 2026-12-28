import { changedObject, withPlace, type Id } from '@zukumi/model';
import type { GridOptions } from '../arrange/grid.ts';
import type { ArrangePlan } from '../contract.ts';
import type { SceneView } from '../scene/open-scene.ts';
import { gridOperations } from './arranging.ts';
import { openLevels } from './grouping.ts';
import { arrangeableOf, movableUnits } from './movable-units.ts';

/** The objects in rows of equal cells, before anything is saved. */
export function gridPlan(
  selected: ReadonlySet<Id>,
  options: GridOptions,
  scene: SceneView,
): ArrangePlan {
  const free = scene.layers.filter(
    ({ object }) => selected.has(object.id) && !scene.isFixed(object),
  );
  const units = movableUnits(free.map(arrangeableOf), scene, openLevels(selected, scene));
  const operations = gridOperations(units, options, scene);
  const objects = operations.flatMap(({ object: id, props }) => {
    const object = scene.get(id)?.object;
    if (object === undefined) return [];
    const placed = withPlace(object, props);
    return props.parent === undefined ? placed : changedObject(placed, { parent: props.parent });
  });
  return { objects, operations };
}
