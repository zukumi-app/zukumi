import type { BoardObject } from '@zukumi/model';
import { canStack } from '../kinds/stack/stack-operations';
import type { ArrangeAction } from '../selection/object-action';
import { countUnits } from './count-units';

const layering = ['to_front', 'to_back', 'to_top', 'to_bottom'] as const;
const aligning = [
  'align_left',
  'align_center',
  'align_right',
  'align_top',
  'align_middle',
  'align_bottom',
] as const;

/** What would have an effect on these unlocked objects. */
export function offeredArranging(
  objects: readonly BoardObject[],
): readonly (ArrangeAction | 'grid' | 'stack')[] {
  if (objects.length === 0) return [];
  const units = countUnits(objects);
  const isGrouped = objects.some(({ props }) => props.groups.length > 0);
  return [
    ...layering,
    'lock',
    'frame_selection',
    ...(units > 1 ? ([...aligning, 'group', 'grid'] as const) : []),
    ...(canStack(objects) ? (['stack'] as const) : []),
    ...(units > 2 ? (['distribute_x', 'distribute_y'] as const) : []),
    ...(isGrouped ? (['ungroup'] as const) : []),
  ];
}
