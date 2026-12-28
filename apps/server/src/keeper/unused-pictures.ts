import type { Id, Seq } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import type { BoardFiles } from './board-files.ts';
import { columnsWithPictures } from './content-columns.ts';

/** Nobody can bring back an object that showed the picture for longer than that. */
const gracePeriodMs = 30 * 24 * 60 * 60_000;
/** Longer ago than any period, for pictures that go together with their object. */
const released = new Date(0);
/** So that the lock of the board is over at once. */
const picturesAtOnce = 100;

/** Table and column. */
const places = columnsWithPictures.map((name): readonly [table: string, column: string] => {
  const [table = '', column = ''] = name.split('.');
  return [table, column];
});

export interface Erased {
  readonly count: number;
  readonly failures: readonly unknown[];
}

/**
 * Notes since when pictures are in use nowhere, and forgets it for those that are again. Deletes
 * nothing. Returns how many are new among the unused. A board that cannot be searched does not keep
 * the others from it, but shows up as a failure.
 */
export async function noteUnusedPictures(database: Database, now: Date): Promise<number> {
  const boards = await database.selectFrom('media').select('board_id').distinct().execute();
  const { count, failures } = await forEach(boards, ({ board_id: board }) =>
    noteOn(database, board, now),
  );
  if (failures.length > 0) throw failures[0];
  return count;
}

async function noteOn(database: Database, board: Id, now: Date): Promise<number> {
  const pictures = await database
    .selectFrom('media')
    .select('id')
    .where('board_id', '=', board)
    .execute();
  const { used, unused } = await sortByUse(database, board, pictures);
  await keepPictures(database, used);
  const { numUpdatedRows } = await database
    .updateTable('media')
    .set({ unused_since: now })
    .where('id', '=', anyOf(unused))
    .where('unused_since', 'is', null)
    .executeTakeFirstOrThrow();
  return Number(numUpdatedRows);
}

/**
 * Pictures of objects that are deleted for good need no period of their own. They go with the next
 * search, unless something else shows them. Has to run before the objects are gone.
 */
export async function releasePictures(
  transaction: DatabaseTransaction,
  board: Id,
  objects: readonly Id[],
): Promise<void> {
  await sql`
    update media set unused_since = ${released}
    where board_id = ${board}::uuid and id::text in (
      select lower(value #>> '{}')
      from deleted_object
      cross join lateral jsonb_path_query(object, ${everyString}) as value
      where board_id = ${board}::uuid and object_id = any(${objects}::uuid[])
    )
  `.execute(transaction);
}

/** Deletes pictures that have been unused for the whole period and still are. Names their boards. */
export async function eraseUnusedPictures(
  database: Database,
  now: Date,
): Promise<Erased & { readonly boards: readonly Id[] }> {
  const rows = await database
    .selectFrom('media')
    .select('board_id')
    .distinct()
    .where('unused_since', '<=', dueUntil(now))
    .execute();
  const boards = rows.map(({ board_id: board }) => board);
  return { ...(await forEach(boards, (board) => eraseOn(database, board, now))), boards };
}

/**
 * Deletes files that belong to no picture any more, on the given boards or all: of deleted pictures, of
 * uploads that never got a picture, and what an interruption has left. A file that cannot be deleted
 * is found again the next time. Files of boards the database does not know stay untouched.
 */
export async function eraseLeftFiles(
  database: Database,
  files: BoardFiles,
  now: Date,
  among: readonly Id[] | null = null,
): Promise<Erased> {
  const boards = await database
    .selectFrom('board')
    .select('id')
    .where('id', '=', anyOf(among ?? (await files.boards())))
    .execute();
  const left: { readonly board: Id; readonly name: string }[] = [];
  for (const { id: board } of boards) {
    const names = await files.namesOn(board);
    // Read after the files, so that the picture of a file is known if there is one.
    const pictures = await database
      .selectFrom('media')
      .select('sha256')
      .where('board_id', '=', board)
      .execute();
    const needed = new Set(pictures.map(({ sha256 }) => sha256.toString('hex')));
    left.push(...names.filter((name) => !needed.has(name)).map((name) => ({ board, name })));
  }
  return forEach(left, async ({ board, name }) =>
    (await files.discard(board, name, now)) ? 1 : 0,
  );
}

/**
 * Searches without a lock, because versions can be large and nobody shall wait for it. Under the lock
 * it only compares the number of the last entry: whoever uses a picture writes one. If there is a new
 * one, the pictures wait for the next run.
 */
async function eraseOn(database: Database, board: Id, now: Date): Promise<number> {
  const before = await database
    .selectFrom('board')
    .select('seq')
    .where('id', '=', board)
    .executeTakeFirst();
  if (before === undefined) return 0;
  const due = await database
    .selectFrom('media')
    .select('id')
    .where('board_id', '=', board)
    .where('unused_since', '<=', dueUntil(now))
    .execute();
  const { used, unused } = await sortByUse(database, board, due);
  await keepPictures(database, used);
  let erased = 0;
  for (let start = 0; start < unused.length; start += picturesAtOnce) {
    const some = unused.slice(start, start + picturesAtOnce);
    const deleted = await deleteUnlessChanged(database, {
      board,
      seq: before.seq,
      pictures: some,
      now,
    });
    if (deleted === null) break;
    erased += deleted;
  }
  return erased;
}

/** Returns `null` if somebody has changed the board since the given entry. */
function deleteUnlessChanged(
  database: Database,
  {
    board,
    seq,
    pictures,
    now,
  }: {
    readonly board: Id;
    readonly seq: Seq;
    readonly pictures: readonly Id[];
    readonly now: Date;
  },
): Promise<number | null> {
  return database.transaction().execute(async (transaction) => {
    const current = await transaction
      .selectFrom('board')
      .select('seq')
      .where('id', '=', board)
      .forNoKeyUpdate()
      .executeTakeFirst();
    if (current?.seq !== seq) return null;
    const { numDeletedRows } = await transaction
      .deleteFrom('media')
      .where('id', '=', anyOf(pictures))
      // Checked again, because somebody may have sent the picture once more.
      .where('unused_since', '<=', dueUntil(now))
      .executeTakeFirstOrThrow();
    return Number(numDeletedRows);
  });
}

async function sortByUse(
  database: Database,
  board: Id,
  pictures: readonly { readonly id: Id }[],
): Promise<{ readonly used: readonly Id[]; readonly unused: readonly Id[] }> {
  const ids = pictures.map(({ id }) => id);
  const used = await usedAmong(database, board, ids);
  return { used: [...used], unused: ids.filter((id) => !used.has(id)) };
}

const everyString = sql.lit('strict $.** ? (@.type() == "string")');

/**
 * Those of the pictures that anything on the board names, in whatever property. It rather keeps too
 * much than overlooks a kind of object that shows its picture in another way.
 */
async function usedAmong(database: Database, board: Id, pictures: readonly Id[]): Promise<Set<Id>> {
  const used = new Set<Id>();
  for (const [table, column] of places) {
    // One after the other, because all versions together can be too much for one statement.
    const versions =
      table === 'board_version'
        ? await database
            .selectFrom('board_version')
            .select('id')
            .where('board_id', '=', board)
            .execute()
        : [null];
    for (const version of versions) {
      const open = pictures.filter((id) => !used.has(id));
      if (open.length === 0) return used;
      const { rows } = await sql<{ id: Id }>`
        select distinct lower(value #>> '{}') as id
        from ${sql.table(table)}
        cross join lateral jsonb_path_query(to_jsonb(${sql.ref(column)}), ${everyString}) as value
        where board_id = ${board}::uuid and lower(value #>> '{}') = any(${open}::text[])
          ${version === null ? sql`` : sql`and id = ${version.id}::uuid`}
      `.execute(database);
      for (const { id } of rows) used.add(id);
    }
  }
  return used;
}

async function keepPictures(database: Database, pictures: readonly Id[]): Promise<void> {
  await database
    .updateTable('media')
    .set({ unused_since: null })
    .where('id', '=', anyOf(pictures))
    .where('unused_since', 'is not', null)
    .execute();
}

/** One that fails does not keep the others from it. */
async function forEach<T>(
  items: readonly T[],
  erase: (item: T) => Promise<number>,
): Promise<Erased> {
  let count = 0;
  const failures: unknown[] = [];
  for (const item of items) {
    try {
      count += await erase(item);
    } catch (failure) {
      failures.push(failure);
    }
  }
  return { count, failures };
}

function dueUntil(now: Date): Date {
  return new Date(now.getTime() - gracePeriodMs);
}

function anyOf(ids: readonly Id[]) {
  return sql<Id>`any(${ids}::uuid[])`;
}
