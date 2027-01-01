import type { Id } from '@zukumi/model';
import type { Database } from '../database/database.ts';

/**
 * Guests of a team may edit at most, whatever their entry says. Elsewhere nothing would limit it. The
 * administration has full access as a guest too.
 */
export async function guestsWithFullEntry(
  database: Database,
  boards: readonly Id[],
): Promise<Map<Id, Id[]>> {
  if (boards.length === 0) return new Map();
  const entries = await database
    .selectFrom('board_access as entry')
    .innerJoin('board', 'board.id', 'entry.board_id')
    .innerJoin('team_member as member', (join) =>
      join
        .onRef('member.team_id', '=', 'board.team_id')
        .onRef('member.account_id', '=', 'entry.account_id'),
    )
    .innerJoin('account', 'account.id', 'entry.account_id')
    .select(['entry.board_id as board', 'entry.account_id as account'])
    .where('entry.board_id', 'in', boards)
    .where('entry.access_right', '=', 'full')
    .where('member.role', '=', 'guest')
    .where('account.role', 'not in', ['owner', 'admin'])
    .orderBy('entry.account_id')
    .execute();
  const guests = Map.groupBy(entries, ({ board }) => board);
  return new Map([...guests].map(([board, found]) => [board, found.map(({ account }) => account)]));
}
