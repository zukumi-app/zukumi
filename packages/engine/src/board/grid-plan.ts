import type { BoardObject, Id } from '@zukumi/model';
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
  const objects = operations.flatMap((operation) => {
    const object = scene.get(operation.object)?.object;
    if (object === undefined || operation.op !== 'set') return [];
    // The changes were made for this very object, which the compiler cannot follow.
    return { ...object, props: { ...object.props, ...operation.props } } as BoardObject;
  });
  return { objects, operations };
}
