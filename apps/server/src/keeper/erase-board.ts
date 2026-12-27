import type { DatabaseTransaction } from '../database/database.ts';
import { OrderRefused, type DeletionOrder } from './deletion-order.ts';

/**
 * Removes a board with everything the database knows about it. The database itself refuses if nobody
 * has ordered it and the time in the trash is not over. A board that is already gone is no mistake,
 * because its pictures may still be there.
 */
export async function eraseBoard(
  transaction: DatabaseTransaction,
  { target }: DeletionOrder,
): Promise<void> {
  // Whoever brings the board back holds the same lock, so the answer stays true until the end.
  const board = await transaction
    .selectFrom('board')
    .select('trashed_at')
    .where('id', '=', target)
    .forUpdate()
    .executeTakeFirst();
  if (board === undefined) return;
  if (board.trashed_at === null) throw new OrderRefused('not_in_trash');
  await transaction.deleteFrom('board').where('id', '=', target).execute();
}
