import type { Id } from '@zukumi/model';
import type { BoardSharing } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';

/** What the organization allows for links of this board. */
export async function linkLimitsOf(database: Database, board: Id): Promise<BoardSharing['limits']> {
  return database
    .selectFrom('board')
    .innerJoin('organization', 'organization.id', 'board.organization_id')
    .select(['highest_link_right as right', 'longest_link_days as days'])
    .where('board.id', '=', board)
    .executeTakeFirstOrThrow();
}
