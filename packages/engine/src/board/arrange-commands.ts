import { limits, orderBetween, type Id, type Operation } from '@zukumi/model';
import { align, distribute, type Alignment } from '../arrange/align.ts';
import { frameAround } from '../arrange/frame.ts';
import type { GridOptions } from '../arrange/grid.ts';
import { changeLayers, type LayerChange } from '../arrange/layers.ts';
import { unitsOf, type Unit } from '../arrange/units.ts';
import type { ObjectTemplate } from '../contract.ts';
import { gridOperations, unitsMoved } from './arranging.ts';
import {
  type Arrangeable,
  arrangeableOf,
  type ArrangedScene,
  movableUnits,
} from './movable-units.ts';

export type ArrangeCommand =
  | { readonly type: 'align'; readonly to: Alignment }
  | { readonly type: 'distribute'; readonly along: 'x' | 'y' }
  | ({ readonly type: 'grid' } & GridOptions)
  | { readonly type: 'to_front' | 'to_back' | 'to_top' | 'to_bottom' }
  /** The id is the one of the new object or group. */
  | { readonly type: 'frame'; readonly id: Id; readonly template: ObjectTemplate<'frame'> }
  | { readonly type: 'group'; readonly id: Id }
  | { readonly type: 'ungroup' | 'lock' | 'unlock' };

const layerChanges = {
  to_front: 'front',
  to_back: 'back',
  to_top: 'top',
  to_bottom: 'bottom',
} as const satisfies Record<string, LayerChange>;

/**
 * What a command changes in the document, nothing if it has no effect. Fixed objects stay as they
 * are. `opened` counts the nested groups the person has opened.
 */
export function arrangeOperations(
  command: ArrangeCommand,
  selected: ReadonlySet<Id>,
  scene: ArrangedScene,
  opened = 0,
): Operation[] {
  const layers = scene.layers.map(arrangeableOf);
  const chosen = layers.filter(({ id }) => selected.has(id));
  const free = chosen.filter(({ object }) => !scene.isFixed(object));
  switch (command.type) {
    case 'align':
      return unitsMoved(align(movableUnits(free, scene, opened), command.to), scene);
    case 'distribute':
      return unitsMoved(distribute(movableUnits(free, scene, opened), command.along), scene);
    case 'grid':
      return gridOperations(movableUnits(free, scene, opened), command, scene);
    case 'to_front':
    case 'to_back':
    case 'to_top':
    case 'to_bottom': {
      const ids = new Set(free.map(({ id }) => id));
      const orders = changeLayers(ids, layers, layerChanges[command.type]);
      return [...orders].map(([object, order]) => ({ op: 'set', object, props: { order } }));
    }
    case 'frame':
      return frameOperations(command, new Set(free.map(({ id }) => id)), layers);
    case 'group':
      return groupOperations(unitsOf(free, opened), free, command.id, opened);
    case 'ungroup':
      return ungroupOperations(free, layers, opened);
    case 'lock':
      return free.map(({ id }) => ({ op: 'set', object: id, props: { locked: true } }));
    case 'unlock':
      return chosen
        .filter(({ object }) => object.props.locked && !scene.isProtected(object))
        .map(({ id }) => ({ op: 'set', object: id, props: { locked: false } }));
  }
}

function frameOperations(
  { id, template }: Extract<ArrangeCommand, { type: 'frame' }>,
  chosen: ReadonlySet<Id>,
  layers: readonly Arrangeable[],
): Operation[] {
  const plan = frameAround(chosen, layers);
  if (plan === null) return [];
  const { rect, parent, order, content } = plan;
  const positions = layers.flatMap(({ object }) =>
    object.kind === 'frame' ? [object.props.position] : [],
  );
  const last = positions.reduce<string | null>(
    (highest, position) => (highest === null || position > highest ? position : highest),
    null,
  );
  const position = orderBetween(last, null);
  const base = { parent, order, groups: [], locked: false };
  return [
    {
      op: 'create',
      object: id,
      kind: 'frame',
      props: { ...template.props, ...rect, ...base, position },
    },
    ...content.map((object): Operation => ({ op: 'set', object, props: { parent: id } })),
  ];
}

function groupOperations(
  units: readonly Unit[],
  members: readonly Arrangeable[],
  group: Id,
  opened: number,
): Operation[] {
  const isTooDeep = members.some(({ groups }) => groups.length >= limits.groupLevels);
  if (units.length < 2 || isTooDeep) return [];
  const grouped = new Set(units.flatMap(({ ids }) => ids));
  return members
    .filter(({ id }) => grouped.has(id))
    .map(({ id, groups }) => ({
      op: 'set',
      object: id,
      props: { groups: groups.toSpliced(opened, 0, group) },
    }));
}

/** Dissolves the outermost group that is not opened, for all of its members. */
function ungroupOperations(
  chosen: readonly Arrangeable[],
  layers: readonly Arrangeable[],
  opened: number,
): Operation[] {
  const dissolved = new Set(chosen.flatMap(({ groups }) => groups[opened] ?? []));
  return layers
    .filter(({ groups }) => dissolved.has(groups[opened] ?? ''))
    .map(({ id, groups }) => ({
      op: 'set',
      object: id,
      props: { groups: groups.toSpliced(opened, 1) },
    }));
}
