import { inTurns } from '@zukumi/engine/turns';
import {
  boardObjectSchema,
  idSchema,
  seqSchema,
  unreadableId,
  type BoardDocument,
  type BoardObject,
  type Id,
  type Unreadable,
} from '@zukumi/model';
import { z } from 'zod';
import { whenPersonLeaves } from '../session/tab-memory';
import { requestLarge } from './request';

// Apart from the other routes, because the schemas of all objects are large and most pages do
// without them.

const frameSchema = z.object({ epoch: idSchema, seq: seqSchema, objects: z.array(z.unknown()) });

/**
 * Checks thousands of objects while the page goes on, because a board can also load anew during work. One
 * that is not valid must not keep the others away.
 */
export async function loadDocument(
  board: Id,
  left: AbortSignal,
): Promise<BoardDocument & Unreadable> {
  const path = `/api/boards/${board}/document`;
  const { objects, ...frame } = await requestLarge(frameSchema, path, left);
  return { ...frame, ...(await inTurns(checkedObjects(objects))) };
}

function* checkedObjects(
  entries: readonly unknown[],
): Generator<undefined, Pick<BoardDocument, 'objects'> & Unreadable> {
  const objects: BoardObject[] = [];
  const unreadable: Id[] = [];
  for (const entry of entries) {
    const object = boardObjectSchema.safeParse(entry);
    if (object.success) objects.push(object.data);
    else unreadable.push(unreadableId(entry));
    yield;
  }
  return unreadable.length === 0 ? { objects } : { objects, unreadable };
}

interface KnownPreview {
  readonly tag: string;
  readonly objects: BoardObject[];
}

export let knownPreviews = new Map<Id, KnownPreview>();

whenPersonLeaves(() => {
  knownPreviews = new Map();
});
