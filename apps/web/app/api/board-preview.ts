import { tolerant, type BoardObject, type Id } from '@zukumi/model';
import { boardPreviewSchema } from '@zukumi/model/service';
import { requestTagged } from './tagged-request';
import { knownPreviews } from './board-content';

/** Asks only whether the picture has changed if it was loaded before. */
export async function loadPreview(board: Id): Promise<BoardObject[]> {
  // What arrives after the person has left ends up where nobody looks any more.
  const previews = knownPreviews;
  const known = previews.get(board);
  const answer = await requestTagged(
    tolerant(boardPreviewSchema),
    `/api/boards/${board}/preview`,
    known?.tag,
  );
  if (answer === 'unchanged') return known?.objects ?? [];
  const { objects } = answer.body;
  if (answer.tag !== null) previews.set(board, { tag: answer.tag, objects });
  return objects;
}
