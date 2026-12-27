import type { BoardObject } from '@zukumi/model';

/** How many things the person sees as one: single objects and whole groups, without connectors. */
export function countUnits(objects: readonly BoardObject[]): number {
  const units = objects
    .filter(({ kind }) => kind !== 'connector')
    .map(({ id, props }) => props.groups[0] ?? id);
  return new Set(units).size;
}
