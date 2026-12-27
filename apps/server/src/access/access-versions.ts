import type { Expression, ExpressionBuilder, SqlBool } from 'kysely';
import type { Database, Tables } from '../database/database.ts';

/**
 * For changes that affect the rights at many boards. Open boards compare the number and check the
 * rights again.
 */
export async function raiseAccessVersions(
  transaction: Database,
  condition: (board: ExpressionBuilder<Tables, 'board'>) => Expression<SqlBool>,
): Promise<void> {
  const boards = transaction
    .selectFrom('board')
    .select('board.id')
    .where(condition)
    // Locked in the same order everywhere, so that two changes cannot wait for each other.
    .orderBy('board.id')
    .forNoKeyUpdate();
  await transaction
    .updateTable('board')
    .set((builder) => ({ access_version: builder('access_version', '+', 1) }))
    .where('id', 'in', boards)
    .execute();
}
