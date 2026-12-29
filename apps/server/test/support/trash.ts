import type { Id } from '@zukumi/model';
import type { Database } from '../../src/database/database.ts';

/** What the list of the trash says about the board. Somebody without access could not read it there. */
export async function trashedAtOf(database: Database, board: Id): Promise<string> {
  const { trashed_at: at } = await database
    .selectFrom('board')
    .select('trashed_at')
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  if (at === null) throw new Error('The board is not in the trash');
  return at.toISOString();
}
