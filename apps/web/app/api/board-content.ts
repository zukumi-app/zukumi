import {
  boardDocumentSchema,
  boardPreviewSchema,
  type BoardDocument,
  type BoardObject,
  type Id,
} from '@zukumi/model';
import { request, requestTagged } from './request';

// Apart from the other routes, because the schemas of all objects are large and most pages do
// without them.

export function loadDocument(board: Id): Promise<BoardDocument> {
  return request(boardDocumentSchema, `/api/boards/${board}/document`);
}

interface KnownPreview {
  readonly tag: string;
  readonly objects: BoardObject[];
}
const knownPreviews = new Map<Id, KnownPreview>();

/** Asks only whether the picture has changed if it was loaded before. */
export async function loadPreview(board: Id): Promise<BoardObject[]> {
  const known = knownPreviews.get(board);
  const answer = await requestTagged(
    boardPreviewSchema,
    `/api/boards/${board}/preview`,
    known?.tag,
  );
  if (answer === 'unchanged') return known?.objects ?? [];
  const { objects } = answer.body;
  if (answer.tag !== null) knownPreviews.set(board, { tag: answer.tag, objects });
  return objects;
}
