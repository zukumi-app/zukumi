import type { Rect } from '@zukumi/model';
import type { DrawGroup, Matrix } from './draw-item.ts';

/** Kept apart from the drawings, so that a changed copy of one does not pass for the same. */
const origins = new WeakMap<DrawGroup, DrawGroup>();

/** The same drawing at another place. */
export function movedGroup(
  group: DrawGroup,
  { matrix, bounds }: { readonly matrix: Matrix; readonly bounds: Rect },
): DrawGroup {
  const result = { ...group, matrix, bounds };
  origins.set(result, origins.get(group) ?? group);
  return result;
}

/** The drawing that has only been moved to become this one, undefined if it is no moved one. */
export function originOf(group: DrawGroup): DrawGroup | undefined {
  return origins.get(group);
}
