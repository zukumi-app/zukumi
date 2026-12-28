import {
  movedBy,
  newHolders,
  withContent,
  withPlace,
  type BoardObject,
  type DocumentView,
  type Id,
  type PlaceProps,
  type Point,
  type Rect,
} from '@zukumi/model';
import { arrangeInGrid, type GridOptions } from '../arrange/grid.ts';
import type { Move, Unit } from '../arrange/units.ts';
import { union } from '../geometry.ts';
import type { ArrangedScene } from './movable-units.ts';

/** Another place for an object, and what holds it from then on if that changes. */
export interface PlacingOperation {
  readonly op: 'set';
  readonly object: Id;
  readonly props: PlaceProps & { readonly parent?: Id | null };
}

/** What a grid is made of. */
export interface GridParts {
  /** With everything that moves along, and as large as that. */
  readonly units: readonly Unit[];
  /** The frame all of them lie in. */
  readonly frame: Rect | null;
}

export function gridParts(units: readonly Unit[], scene: ArrangedScene): GridParts {
  const document = documentOf(scene);
  const holders = new Set(
    units.flatMap(({ ids }) => ids.map((id) => document.get(id)?.props.parent ?? null)),
  );
  const [holder = null, second] = holders;
  return {
    units: units.map((unit) => {
      const ids = [...withContent(unit.ids, document)];
      const rects = ids.flatMap((id) => scene.get(id)?.rect ?? []);
      return { ...unit, ids, rect: union(rects) ?? unit.rect };
    }),
    frame: holder === null || second !== undefined ? null : (scene.get(holder)?.rect ?? null),
  };
}

/** Units in rows of equal cells. */
export function gridOperations(
  units: readonly Unit[],
  options: GridOptions,
  scene: ArrangedScene,
): PlacingOperation[] {
  const parts = gridParts(units, scene);
  return unitsMoved(arrangeInGrid(parts.units, options, parts.frame), scene);
}

/** Moves units with everything they hold, and settles which frame holds them afterwards. */
export function unitsMoved(moves: readonly Move[], scene: ArrangedScene): PlacingOperation[] {
  const document = documentOf(scene);
  const changes = new Map<Id, PlacingOperation['props']>();
  for (const { ids, by } of moves) {
    for (const id of withContent(ids, document)) {
      const object = document.get(id);
      const props = object === undefined ? {} : changedPlace(object, by);
      if (Object.keys(props).length > 0) changes.set(id, props);
    }
  }
  const moved = new Map(
    [...changes].flatMap(([id, props]) => {
      const object = document.get(id);
      return object === undefined ? [] : [[id, withPlace(object, props)] as const];
    }),
  );
  for (const [id, parent] of newHolders(moved, document, (each) => scene.get(each)?.box.height)) {
    changes.set(id, { ...changes.get(id), parent });
  }
  return [...changes].map(([object, props]) => ({ op: 'set', object, props }));
}

/** Only the changed axis is written, so that a change of the other one by someone else remains. */
function changedPlace(object: BoardObject, by: Point): PlaceProps {
  const { x, y, ...others } = movedBy(object, by);
  return {
    ...others,
    ...(x !== undefined && x !== object.props.x && { x }),
    ...(y !== undefined && y !== object.props.y && { y }),
  };
}

function documentOf(scene: ArrangedScene): DocumentView {
  return {
    size: scene.layers.length,
    get: (id) => scene.get(id)?.object,
    ids: () => scene.layers.map(({ object }) => object.id),
  };
}
