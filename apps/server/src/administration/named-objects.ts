import { completeObject, type BoardObject, type Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { readBoard } from '../document/document-store.ts';

interface NamedObject {
  readonly board: Id;
  readonly object: BoardObject;
  readonly isDeleted: boolean;
}

/**
 * Objects that name the person in one of the properties, on the boards and among the deleted ones.
 * Needs a transaction that sees one moment only, otherwise an object can be missing or appear twice.
 */
export async function objectsNaming(
  transaction: Database,
  person: Id,
  properties: readonly string[],
): Promise<NamedObject[]> {
  const { rows } = await sql<NamedObject>`
    select board_id as board, object, is_deleted as "isDeleted"
    from (
      select board_id, jsonb_array_elements(objects) as object, false as is_deleted
      from board_snapshot join board on board.id = board_id and board.seq = board_snapshot.seq
      union all
      select board_id, object, true from deleted_object
    ) as stored
    where exists (
      select from unnest(${properties}::text[]) as name
      where object -> 'props' ->> name = ${person}
    )
  `.execute(transaction);
  const named = rows.map((row) => ({ ...row, object: completeObject(row.object) }));
  for (const board of await boardsAheadOfSnapshot(transaction)) {
    const loaded = await readBoard(transaction, board);
    if (loaded === null) continue;
    const now = new Date();
    for (const object of loaded.state.objects.values()) {
      const isNamed = Object.entries(object.props).some(
        ([name, value]) => value === person && properties.includes(name),
      );
      // Nobody may see yet what is still held back.
      if (isNamed && !loaded.held.holds(object.id, now)) {
        named.push({ board, object, isDeleted: false });
      }
    }
  }
  return named;
}

/** Snapshots follow the changes only after a while. */
async function boardsAheadOfSnapshot(transaction: Database): Promise<Id[]> {
  const boards = await transaction
    .selectFrom('board')
    .leftJoin('board_snapshot as snapshot', 'snapshot.board_id', 'board.id')
    .select('board.id')
    .where((row) => row('board.seq', '>', row.fn.coalesce('snapshot.seq', row.val(0))))
    .orderBy('board.id')
    .execute();
  return boards.map(({ id }) => id);
}
