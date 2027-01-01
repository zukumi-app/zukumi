import { sql } from 'kysely';
import type { DatabaseTransaction } from '../database/database.ts';
import { OrderRefused, type DeletionOrder } from './deletion-order.ts';

/**
 * Takes an order back that nobody has given by hand if the time in the trash is not over any more, such
 * as after a longer period was chosen. Tells whether it did. Holds the board until the end.
 */
export async function withdrawIfEarly(
  transaction: DatabaseTransaction,
  { id, target, ordered_by: orderedBy }: DeletionOrder,
): Promise<boolean> {
  if (orderedBy !== null) return false;
  await transaction.selectFrom('board').select('id').where('id', '=', target).forUpdate().execute();
  const { numAffectedRows } = await sql`
    delete from deletion_order where id = ${id} and exists (
      select from board join organization on organization.id = board.organization_id
      where board.id = ${target}
        and board.trashed_at > now() - make_interval(hours => 24 * organization.trash_days)
    )
  `.execute(transaction);
  return numAffectedRows === 1n;
}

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
