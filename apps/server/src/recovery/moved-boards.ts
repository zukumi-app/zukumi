import { idSchema, type Id } from '@zukumi/model';
import { z } from 'zod';
import type { Database } from '../database/database.ts';
import type { RecoveryRecord } from './recovery-list.ts';

const ownerSchema = z.object({ owner_id: idSchema.nullable() });

/**
 * Leaves out projects that were deleted later. Their boards stay in the team, and a project the backup
 * does not know would keep them from getting there.
 */
export function withoutDeletedProjects(records: readonly RecoveryRecord[]): RecoveryRecord[] {
  const deleted = new Set(
    records.flatMap(({ source, key, change }) =>
      source === 'project' && change === null ? [key['id']] : [],
    ),
  );
  return records.map((record) => {
    const { source, change } = record;
    if (source !== 'board' || change === null || !deleted.has(change['project_id'])) return record;
    return { ...record, change: { ...change, project_id: null } };
  });
}

/**
 * Stops the deletion of accounts that would take a board with them which no longer belonged to them, but
 * could not be moved again. They stay locked, and somebody has to give the board to another person first.
 */
export async function keepFormerOwners(
  database: Database,
  records: readonly RecoveryRecord[],
): Promise<readonly { readonly account: Id; readonly board: Id }[]> {
  const kept: { account: Id; board: Id }[] = [];
  for (const [board, owner] of lastOwners(records)) {
    const former = await database
      .selectFrom('board')
      .innerJoin('account', 'account.id', 'board.owner_id')
      .select('account.id')
      .where('board.id', '=', board)
      .where('board.owner_id', 'is distinct from', owner)
      .where('account.deletion_at', 'is not', null)
      .executeTakeFirst();
    if (former !== undefined) kept.push({ account: former.id, board });
  }
  for (const { account } of kept) {
    await database
      .updateTable('account')
      .set({ deletion_at: null })
      .where('id', '=', account)
      .execute();
  }
  return kept;
}

/** `null` for boards that belonged to a team in the end. */
function lastOwners(records: readonly RecoveryRecord[]): Map<Id, Id | null> {
  const owners = new Map<Id, Id | null>();
  for (const { source, key, change } of records) {
    if (source !== 'board') continue;
    const [board, given] = [idSchema.safeParse(key['id']), ownerSchema.safeParse(change)];
    if (board.success && given.success) owners.set(board.data, given.data.owner_id);
  }
  return owners;
}
