import { deleteOperations, linesWithout } from '@zukumi/model';
import type { Intent } from '../contract.ts';
import type { Acting } from './acting.ts';
import type { Placing } from './placing.ts';

/** Deletes what is selected together with everything that makes no sense without it. Null for nothing. */
export function deletionOf(
  acting: Acting,
  placing: Placing,
): Extract<Intent, { type: 'commit' }> | null {
  const { document, settings } = acting.board;
  const saved = acting.movable(acting.selection.ids).filter((id) => document.get(id) !== undefined);
  if (settings.readOnly || saved.length === 0) return null;
  // Topics go with everything that belongs to them, or it would be scattered over the board.
  const gone = new Set(saved.flatMap((id) => [id, ...acting.scene.topicsBelow(id)]));
  // A connector that nobody may delete by hand stays with a free end.
  const along = acting.movable(linesWithout(gone, document));
  for (const id of along) gone.add(id);
  const operations = deleteOperations(gone, document, (id) => acting.heightOf(id));
  return {
    type: 'commit',
    operations: placing.outsideOf(gone, operations, acting.sceneFor(saved)),
    select: [],
    ...(along.length > 0 && { connectorsAlong: along.length }),
  };
}
