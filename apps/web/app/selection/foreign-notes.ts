import type { BoardObject, Id } from '@zukumi/model';

/** Fewer than this somebody can look through before deleting them. */
const mostWithoutAsking = 20;

/** Notes somebody else has written, or nobody knows who. */
export function countForeignNotes(objects: readonly BoardObject[], own: Id | null): number {
  return objects.filter(({ kind, props }) => kind === 'note' && !isBy(props, own)).length;
}

function isBy(props: BoardObject['props'], own: Id | null): boolean {
  return own !== null && 'author' in props && props.author === own;
}

/** Their number if somebody should confirm it before they are deleted, otherwise `null`. */
export function foreignNotesToConfirm(
  objects: readonly BoardObject[],
  own: Id | null,
): number | null {
  const count = countForeignNotes(objects, own);
  return count > mostWithoutAsking ? count : null;
}
