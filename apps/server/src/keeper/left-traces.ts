import type { Id, Seq } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database, DatabaseTransaction } from '../database/database.ts';

interface Lost {
  readonly id: Id;
  /** Of the board when the object was missing. */
  readonly seq: Seq;
}

/**
 * Deletes reactions to objects and notes for presenting them if the objects are neither on the board,
 * nor among the deleted or hidden ones, nor in a version. Counts the objects. A board that somebody is changing waits
 * for the next run.
 */
export async function eraseLeftTraces(
  database: Database,
  _now: Date,
  atMost: number,
): Promise<number> {
  // Only a board that has forgotten objects can have something left of them.
  const { rows: boards } = await sql<{ id: Id }>`
    select id from board
    where forgotten_seq > 0 and (
      exists (select from note_reaction where board_id = board.id)
      or exists (select from presenter_note where board_id = board.id)
    )
    order by id
  `.execute(database);
  let erased = 0;
  for (const { id: board } of boards) {
    if (erased >= atMost) break;
    erased += await eraseOn(database, board, atMost - erased);
  }
  return erased;
}

/**
 * Searches without a lock, because boards and their versions can be large. Under the lock it only
 * compares the number. That covers versions as well: a new one contains what is on the board, and one
 * of an older stand is given up once objects have been forgotten.
 */
async function eraseOn(database: Database, board: Id, atMost: number): Promise<number> {
  const lost = await lostObjects(database, board, atMost);
  const [first] = lost;
  if (first === undefined) return 0;
  return database.transaction().execute(async (transaction) => {
    const current = await transaction
      .selectFrom('board')
      .select('seq')
      .where('id', '=', board)
      .forNoKeyUpdate()
      .executeTakeFirst();
    if (current?.seq !== first.seq) return 0;
    await eraseTraces(
      transaction,
      board,
      lost.map(({ id }) => id),
    );
    return lost.length;
  });
}

/** Deletes the reactions to the objects and the notes for presenting them. */
export async function eraseTraces(
  transaction: DatabaseTransaction,
  board: Id,
  objects: readonly Id[],
): Promise<void> {
  const named = sql<Id>`any(${objects}::uuid[])`;
  await transaction
    .deleteFrom('note_reaction')
    .where('board_id', '=', board)
    .where('object_id', '=', named)
    .execute();
  await transaction
    .deleteFrom('presenter_note')
    .where('board_id', '=', board)
    .where('frame_id', '=', named)
    .execute();
}

/** None if the snapshot is older than the board, because it could miss an object. */
async function lostObjects(
  database: Database,
  board: Id,
  atMost: number,
): Promise<readonly Lost[]> {
  const { rows } = await sql<Lost>`
    with kept as materialized (
      select (object ->> 'id')::uuid as id
      from board_snapshot cross join lateral jsonb_array_elements(objects) as object
      where board_id = ${board}::uuid
      union all
      select object_id from deleted_object where board_id = ${board}::uuid
      union all
      select object_id from withheld_object where board_id = ${board}::uuid
    ), named as (
      select object_id as id from note_reaction where board_id = ${board}::uuid
      union
      select frame_id from presenter_note where board_id = ${board}::uuid
    )
    select named.id, board.seq
    from named
    join board on board.id = ${board}::uuid
    join board_snapshot as snapshot on snapshot.board_id = board.id and snapshot.seq = board.seq
    where not exists (select from kept where kept.id = named.id)
      and not exists (
        select from board_version as version
        cross join lateral jsonb_array_elements(version.objects) as object
        where version.board_id = ${board}::uuid and object ->> 'id' = named.id::text
      )
    limit ${atMost}
  `.execute(database);
  return rows;
}
