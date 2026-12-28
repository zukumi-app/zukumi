import type { Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { loadBoard, saveSnapshot } from '../document/document-store.ts';
import { forgetObjects, setComment, setName } from './board-texts.ts';

/** How many names or comments are compared at once, whether they differ or not. */
const comparedAtOnce = 1_000;

export interface Indexed {
  readonly names: number;
  readonly comments: number;
  readonly boards: number;
  /** Boards whose contents are damaged. Nobody finds anything in them until they are repaired. */
  readonly unreadable: readonly Id[];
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
    ...(await indexBoards(database, clock)),
  };
}

interface Page {
  readonly count: number;
  /** Where the next page begins, `null` after the last one. */
  readonly last: Id | null;
}

type IndexPage = (database: Database, after: Id | null) => Promise<Page>;

/** Each page has a transaction of its own, so that nobody waits long for a lock. */
async function allPages(database: Database, indexPage: IndexPage): Promise<number> {
  let count = 0;
  let after: Id | null = null;
  do {
    const page: Page = await indexPage(database, after);
    count += page.count;
    after = page.last;
  } while (after !== null);
  return count;
}

const indexNames = (database: Database): Promise<number> => allPages(database, indexNamesAfter);
const indexComments = (database: Database): Promise<number> =>
  allPages(database, indexCommentsAfter);

/** The ids are read first, because a query for what differs reads everything if nothing does. */
async function nextIds(
  database: Database,
  table: 'board' | 'comment',
  after: Id | null,
): Promise<Id[]> {
  const rows = await database
    .selectFrom(table)
    .select('id')
    .$if(after !== null, (query) => query.where('id', '>', after ?? ''))
    .orderBy('id')
    .limit(comparedAtOnce)
    .execute();
  return rows.map(({ id }) => id);
}

async function indexNamesAfter(database: Database, after: Id | null): Promise<Page> {
  return database.transaction().execute(async (transaction) => {
    const ids = await nextIds(transaction, 'board', after);
    const boards = await transaction
      .selectFrom('board')
      .select(['board.id', 'board.name'])
      .where('board.id', '=', anyOf(ids))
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
    return { count: boards.length, last: ids.at(-1) ?? null };
  });
}

/** The same text that the index gets, to find what differs without reading everything. */
const written = sql<string>`(
  select coalesce(string_agg(
    case part ->> 'type' when 'text' then part ->> 'text' else ' ' end, '' order by place
  ), '')
  from jsonb_array_elements(comment.body) with ordinality as parts (part, place)
)`;

async function indexCommentsAfter(database: Database, after: Id | null): Promise<Page> {
  return database.transaction().execute(async (transaction) => {
    const ids = await nextIds(transaction, 'comment', after);
    const comments = await transaction
      .selectFrom('comment')
      .innerJoin('comment_thread as thread', 'thread.id', 'comment.thread_id')
      .select([
        'thread.board_id as board',
        'comment.id',
        'thread.object_id as object',
        'comment.body',
      ])
      .where('comment.id', '=', anyOf(ids))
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
      .orderBy('comment.id')
      // Nobody changes a comment between reading and writing its text.
      .forNoKeyUpdate('comment')
      .execute();
    for (const { board, ...comment } of comments) await setComment(transaction, board, comment);
    return { count: comments.length, last: ids.at(-1) ?? null };
  });
}

async function indexBoards(
  database: Database,
  clock: Clock,
): Promise<Pick<Indexed, 'boards' | 'unreadable'>> {
  const boards = await database
    .selectFrom('board')
    .leftJoin('board_snapshot as snapshot', 'snapshot.board_id', 'board.id')
    .select('board.id')
    .where((where) =>
      where('board.seq', '>', where.fn.coalesce('snapshot.indexed_seq', where.lit(0))),
    )
    .execute();
  let count = 0;
  const unreadable: Id[] = [];
  for (const { id } of boards) {
    try {
      if (await indexBoard(database, clock, id)) count += 1;
    } catch (error) {
      if (!isDamage(error)) throw error;
      await forgetObjects(database, id);
      unreadable.push(id);
    }
  }
  return { boards: count, unreadable };
}

function anyOf(ids: readonly Id[]): RawBuilder<Id> {
  return sql<Id>`any(${ids}::uuid[])`;
}

/** Contents of another form than expected. Everything else concerns all boards. */
function isDamage(error: unknown): boolean {
  return error instanceof TypeError || error instanceof z.ZodError;
}

async function indexBoard(database: Database, clock: Clock, board: Id): Promise<boolean> {
  const loaded = await loadBoard(database, board);
  // What has to wait until everybody may see it, comes with the next snapshot of a server.
  if (loaded === null || loaded.held.restAt(clock.now()) > 0) return false;
  await saveSnapshot(database, board, loaded.state, clock.now());
  return true;
}
