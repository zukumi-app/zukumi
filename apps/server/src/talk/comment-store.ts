import type { Id } from '@zukumi/model';
import {
  mentionedIn,
  type Comment,
  type CommentBody,
  type Thread,
  type ThreadAnchor,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import type { Selectable } from 'kysely';
import type { Database } from '../database/database.ts';
import type { TalkTables } from './tables.ts';

export type StoredThread = Selectable<TalkTables['comment_thread']>;
export type StoredComment = Selectable<TalkTables['comment']>;

/** What decides whether everybody has to be told about a thread. */
export interface ThreadMark {
  readonly id: Id;
  readonly version: number;
  readonly object: Id | null;
}

export async function talkVersionOf(database: Database, board: Id): Promise<number> {
  const { version } = await database
    .selectFrom('board')
    .select('talk_version as version')
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  return version;
}

/** All threads of the board in which something is left. */
export async function threadMarks(database: Database, board: Id): Promise<ThreadMark[]> {
  return database
    .selectFrom('comment_thread as thread')
    .select(['thread.id', 'thread.version', 'thread.object_id as object'])
    .where('thread.board_id', '=', board)
    .where((builder) =>
      builder.exists(
        builder
          .selectFrom('comment')
          .select('comment.id')
          .whereRef('comment.thread_id', '=', 'thread.id')
          .where('comment.deleted_at', 'is', null),
      ),
    )
    .execute();
}

export async function threadOf(
  database: Database,
  board: Id,
  thread: Id,
): Promise<StoredThread | null> {
  const row = await database
    .selectFrom('comment_thread')
    .selectAll()
    .where('id', '=', thread)
    .where('board_id', '=', board)
    .executeTakeFirst();
  return row ?? null;
}

/** Oldest first. */
export async function commentsIn(
  database: Database,
  threads: readonly Id[],
): Promise<StoredComment[]> {
  return database
    .selectFrom('comment')
    .selectAll()
    .where('thread_id', 'in', threads)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
}

/** Complete threads, the oldest first. */
export async function readThreads(
  database: Database,
  board: Id,
  ids: readonly Id[],
): Promise<Thread[]> {
  if (ids.length === 0) return [];
  const threads = await database
    .selectFrom('comment_thread')
    .selectAll()
    .where('board_id', '=', board)
    .where('id', 'in', ids)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const comments = Map.groupBy(await commentsIn(database, ids), ({ thread_id: thread }) => thread);
  return threads.map((thread) => ({
    id: thread.id,
    version: thread.version,
    anchor: anchorOf(thread),
    isResolved: thread.resolved_at !== null,
    comments: (comments.get(thread.id) ?? []).map(toComment),
  }));
}

/** Who has written about the objects, by object. Deleted comments do not count. */
export async function commentersOf(
  database: Database,
  board: Id,
  objects: readonly Id[],
): Promise<Map<Id, Set<Id>>> {
  if (objects.length === 0) return new Map();
  const rows = await database
    .selectFrom('comment_thread as thread')
    .innerJoin('comment', 'comment.thread_id', 'thread.id')
    .select(['thread.object_id as object', 'comment.author_id as author'])
    .distinct()
    .where('thread.board_id', '=', board)
    .where('thread.object_id', 'in', objects)
    .where('comment.deleted_at', 'is', null)
    .execute();
  const commenters = new Map<Id, Set<Id>>();
  for (const { object, author } of rows) {
    if (object !== null) commenters.set(object, (commenters.get(object) ?? new Set()).add(author));
  }
  return commenters;
}

/** Everybody the threads name. */
export function peopleIn(threads: readonly Thread[]): Id[] {
  const people = threads.flatMap(({ comments }) =>
    comments.flatMap(({ author, body }) => [author, ...(body === null ? [] : mentionedIn(body))]),
  );
  return [...new Set(people)];
}

/** Needs the lock of the board. */
export async function countTalkChange(transaction: Database, board: Id): Promise<number> {
  const { version } = await transaction
    .updateTable('board')
    .set((builder) => ({ talk_version: builder('talk_version', '+', 1) }))
    .where('id', '=', board)
    .returning('talk_version as version')
    .executeTakeFirstOrThrow();
  return version;
}

export async function insertComment(
  transaction: Database,
  thread: Id,
  { id, author, body }: { id: Id; author: Id; body: CommentBody },
  now: Date,
): Promise<void> {
  await transaction
    .insertInto('comment')
    .values({
      id,
      thread_id: thread,
      author_id: author,
      body: JSON.stringify(body),
      created_at: now,
    })
    .execute();
}

function anchorOf({ object_id: object, place }: StoredThread): ThreadAnchor {
  if (object !== null) return { type: 'object', object };
  if (place === null) throw new Error('Every thread has a place');
  return { type: 'point', at: place };
}

function toComment({ id, author_id, body, ...times }: StoredComment): Comment {
  return {
    id,
    author: author_id,
    at: times.created_at.toISOString(),
    isEdited: times.edited_at !== null,
    body: times.deleted_at === null ? body : null,
  };
}

/** Roughly what author, time and id add to the text of a comment. */
const charactersAround = 200;

/** Size of all comments that are delivered. Deleted ones make room at once. */
export async function sizeOfTalk(transaction: Database, board: Id): Promise<number> {
  const { size } = await transaction
    .selectFrom('comment')
    .innerJoin('comment_thread', 'comment_thread.id', 'comment.thread_id')
    .select(
      sql<number>`coalesce(sum(length(comment.body::text) + ${charactersAround}::int), 0)::int`.as(
        'size',
      ),
    )
    .where('comment_thread.board_id', '=', board)
    .where('comment.deleted_at', 'is', null)
    .executeTakeFirstOrThrow();
  return size;
}
