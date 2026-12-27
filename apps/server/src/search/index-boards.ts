import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { loadBoard, saveSnapshot } from '../document/document-store.ts';
import { setComment, setName } from './board-texts.ts';

const commentsAtOnce = 1_000;

export interface Indexed {
  readonly names: number;
  readonly comments: number;
  readonly boards: number;
}

/**
 * Catches up with what was written before the search existed or by a server that does not know it. Has
 * to run once more after the last of those servers has ended, because until then deleted texts may
 * still be found.
 */
export async function indexMissing(database: Database, clock: Clock): Promise<Indexed> {
  return {
    names: await indexNames(database),
    comments: await indexComments(database),
    boards: await indexBoards(database, clock),
  };
}

async function indexNames(database: Database): Promise<number> {
  return database.transaction().execute(async (transaction) => {
    const boards = await transaction
      .selectFrom('board')
      .select(['board.id', 'board.name'])
      .where((board) =>
        board.not(
          board.exists(
            board
              .selectFrom('board_text as known')
              .select('known.source_id')
              .whereRef('known.board_id', '=', 'board.id')
              .where('known.source', '=', 'name')
              .whereRef('known.text', '=', 'board.name'),
          ),
        ),
      )
      .orderBy('board.id')
      // Nobody renames a board between reading and writing its name.
      .forNoKeyUpdate()
      .execute();
    for (const { id, name } of boards) await setName(transaction, id, name);
    return boards.length;
  });
}

async function indexComments(database: Database): Promise<number> {
  let count = 0;
  let after: Id | null = null;
  do {
    const page = await indexCommentsAfter(database, after);
    count += page.count;
    after = page.last;
  } while (after !== null);
  return count;
}

/** The same text that the index gets, to find what differs without reading everything. */
const written = sql<string>`(
  select coalesce(string_agg(
    case part ->> 'type' when 'text' then part ->> 'text' else ' ' end, '' order by place
  ), '')
  from jsonb_array_elements(comment.body) with ordinality as parts (part, place)
)`;

async function indexCommentsAfter(
  database: Database,
  after: Id | null,
): Promise<{ readonly count: number; readonly last: Id | null }> {
  return database.transaction().execute(async (transaction) => {
    const comments = await transaction
      .selectFrom('comment')
      .innerJoin('comment_thread as thread', 'thread.id', 'comment.thread_id')
      .select([
        'thread.board_id as board',
        'comment.id',
        'thread.object_id as object',
        'comment.body',
      ])
      .where((comment) =>
        comment.not(
          comment.exists(
            comment
              .selectFrom('board_text as known')
              .select('known.source_id')
              .whereRef('known.comment_id', '=', 'comment.id')
              .where('known.text', '=', written),
          ),
        ),
      )
      .$if(after !== null, (query) => query.where('comment.id', '>', after ?? ''))
      .orderBy('comment.id')
      .limit(commentsAtOnce)
      // Nobody changes a comment between reading and writing its text.
      .forNoKeyUpdate('comment')
      .execute();
    for (const { board, ...comment } of comments) await setComment(transaction, board, comment);
    return { count: comments.length, last: comments.at(-1)?.id ?? null };
  });
}

async function indexBoards(database: Database, clock: Clock): Promise<number> {
  const boards = await database
    .selectFrom('board')
    .leftJoin('board_snapshot as snapshot', 'snapshot.board_id', 'board.id')
    .select('board.id')
    .where((where) =>
      where('board.seq', '>', where.fn.coalesce('snapshot.indexed_seq', where.lit(0))),
    )
    .execute();
  let count = 0;
  for (const { id } of boards) if (await indexBoard(database, clock, id)) count += 1;
  return count;
}

async function indexBoard(database: Database, clock: Clock, board: Id): Promise<boolean> {
  const loaded = await loadBoard(database, board);
  // What has to wait until everybody may see it, comes with the next snapshot of a server.
  if (loaded === null || loaded.held.restAt(clock.now()) > 0) return false;
  await saveSnapshot(database, board, loaded.state, clock.now());
  return true;
}
