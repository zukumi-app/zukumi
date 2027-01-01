import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { DatabaseTransaction } from '../database/database.ts';

/**
 * Lists objects as deleted that the backup has in versions only, each as the newest version has it. An
 * order erases only what is listed, and then cleans the versions as well.
 */
export async function listFromVersions(
  transaction: DatabaseTransaction,
  board: Id,
  objects: readonly Id[],
  at: Date,
): Promise<void> {
  const versions = await transaction
    .selectFrom('board_version')
    .select('id')
    .where('board_id', '=', board)
    .orderBy('created_at', 'desc')
    .execute();
  // One after the other, because all versions together can be too much for one statement.
  for (const { id } of versions) {
    await sql`
      insert into deleted_object (board_id, object_id, seq, object, deleted_at)
      select board.id, (object ->> 'id')::uuid, board.seq, object, ${at}::timestamptz
      from board_version
      join board on board.id = board_version.board_id
      cross join lateral jsonb_array_elements(board_version.objects) as object
      where board_version.id = ${id}::uuid and object ->> 'id' = any(${objects}::text[])
      on conflict do nothing
    `.execute(transaction);
  }
}
