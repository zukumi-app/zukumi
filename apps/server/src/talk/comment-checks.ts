import { type Id, limits } from '@zukumi/model';
import type { Database } from '../database/database.ts';
import { formerIds } from '../document/document-store.ts';
import { ProblemException } from '../http/problem.ts';
import { sizeOfTalk, type StoredComment } from './comment-store.ts';

/** Whether exactly this comment was saved before. Any other use of its id is refused. */
export async function isRepeated(
  transaction: Database,
  { board, thread, comment }: Place,
  person: Id,
): Promise<boolean> {
  const stored = await transaction
    .selectFrom('comment')
    .innerJoin('comment_thread', 'comment_thread.id', 'comment.thread_id')
    .select(['comment.author_id', 'comment.thread_id', 'comment_thread.board_id'])
    .where('comment.id', '=', comment)
    .executeTakeFirst();
  if (stored === undefined) return false;
  const isSame =
    stored.author_id === person && stored.thread_id === thread && stored.board_id === board;
  if (!isSame) throw new ProblemException('id_taken');
  return true;
}

export async function requireNewThread(
  transaction: Database,
  board: Id,
  thread: Id,
): Promise<void> {
  const taken = await transaction
    .selectFrom('comment_thread')
    .select('id')
    .where('id', '=', thread)
    .executeTakeFirst();
  if (taken !== undefined) throw new ProblemException('id_taken');
  const { threads } = await transaction
    .selectFrom('comment_thread')
    .select((builder) => builder.fn.countAll<number>().as('threads'))
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  if (threads >= limits.threadsPerBoard) throw new ProblemException('quota_exceeded');
}

/** Needs the lock of the board. The object may have gone while the request waited for it. */
export async function requireStillThere(
  transaction: Database,
  board: Id,
  object: Id | null,
): Promise<void> {
  if (object === null) return;
  const former = await formerIds(transaction, board, [object]);
  if (former.has(object)) throw new ProblemException('not_found');
}

/** Comes after the change, which is undone if there is too much now. */
export async function requireRoom(transaction: Database, board: Id): Promise<void> {
  if ((await sizeOfTalk(transaction, board)) <= limits.commentCharactersPerBoard) return;
  throw new ProblemException('quota_exceeded');
}

export async function requireComment(
  transaction: Database,
  thread: Id,
  comment: Id,
): Promise<StoredComment> {
  const stored = await transaction
    .selectFrom('comment')
    .selectAll()
    .where('id', '=', comment)
    .where('thread_id', '=', thread)
    .executeTakeFirst();
  if (stored === undefined) throw new ProblemException('not_found');
  return stored;
}

/** One comment and where it belongs. */
export interface Place {
  readonly board: Id;
  readonly thread: Id;
  readonly comment: Id;
}
