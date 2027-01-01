import type { Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';

/**
 * For somebody who becomes an owner of a team. They have not been told which boards go to the trash
 * because nobody uses them, so the period for these boards starts again. Comes after their locks.
 */
export async function forgetUnusedNotices(transaction: Database, team: Id): Promise<void> {
  await transaction
    .updateTable('board')
    .set({ unused_notice_at: null })
    .where('team_id', '=', team)
    .where('unused_notice_at', 'is not', null)
    .execute();
}
