import { boardDocumentSchema, type BoardDocument, type BoardObject, type Id } from '@zukumi/model';
import { whenPersonLeaves } from '../session/tab-memory';
import { request } from './request';

// Apart from the other routes, because the schemas of all objects are large and most pages do
// without them.

export function loadDocument(board: Id): Promise<BoardDocument> {
  return request(boardDocumentSchema, `/api/boards/${board}/document`);
}

interface KnownPreview {
  readonly tag: string;
  readonly objects: BoardObject[];
}

export let knownPreviews = new Map<Id, KnownPreview>();

whenPersonLeaves(() => {
  knownPreviews = new Map();
});
