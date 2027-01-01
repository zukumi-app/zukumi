import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';
import { isBeingErased } from '../document/document-store.ts';
import { eraseObjects } from './erase-objects.ts';

/**
 * Erases all objects that were deleted longer ago than the organization keeps them, one board after the
 * other and in portions of the given size. A board that is not ready for it does not keep the others
 * from it, but shows up as a failure. Versions keep what they contain, because they have periods of
 * their own.
 */
export async function eraseOldObjects(
  database: Database,
  now: Date,
  atMost: number,
): Promise<number> {
  const boards = await oldObjects(database, now)
    .select('deleted_object.board_id')
    .distinct()
    .execute();
  let erased = 0;
  const failures: unknown[] = [];
  for (const { board_id: board } of boards) {
    try {
      erased += await eraseAllOn(database, board, now, atMost);
    } catch (failure) {
      failures.push(failure);
    }
  }
  if (failures.length > 0) throw failures[0];
  return erased;
}

async function eraseAllOn(
  database: Database,
  board: Id,
  now: Date,
  atMost: number,
): Promise<number> {
  let total = 0;
  let erased: number;
  do {
    erased = await eraseOn(database, board, now, atMost);
    total += erased;
  } while (erased >= atMost);
  return total;
}

function eraseOn(database: Database, board: Id, now: Date, atMost: number): Promise<number> {
  return database.transaction().execute(async (transaction) => {
    // Chosen under the lock, because somebody may bring an object back at this moment.
    await transaction
      .selectFrom('board')
      .select('id')
      .where('id', '=', board)
      .forNoKeyUpdate()
      .execute();
    const old = await oldObjects(transaction, now)
      .select('deleted_object.object_id as id')
      .where('deleted_object.board_id', '=', board)
      .orderBy('deleted_object.deleted_at')
      .limit(atMost)
      .execute();
    if (old.length === 0) return 0;
    await eraseObjects(transaction, { board_id: board, objects: old.map(({ id }) => id) });
    return old.length;
  });
}

/** Without those of an open order. It also cleans the versions and needs the objects for that. */
function oldObjects(database: Database, now: Date) {
  return database
    .selectFrom('deleted_object')
    .where((builder) => builder.not(isBeingErased(builder)))
    .where(
      sql<boolean>`deleted_object.deleted_at < (
        select ${now}::timestamptz - make_interval(hours => 24 * organization.deleted_object_days)
        from board join organization on organization.id = board.organization_id
        where board.id = deleted_object.board_id
      )`,
    );
}
