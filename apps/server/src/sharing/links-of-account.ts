import type { Id } from '@zukumi/model';
import type { AuditLog } from '../audit/audit-log.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import { endOf } from './link-state.ts';

export async function countLinksOnOtherBoards(
  database: Database,
  account: Id,
  now: Date,
): Promise<number> {
  const { count } = await linksOnOtherBoards(database, account, now)
    .select(({ fn }) => fn.countAll<number>().as('count'))
    .executeTakeFirstOrThrow();
  return count;
}

/** Returns the boards, so that the caller can tell everybody who has one of them open. */
export async function revokeLinksOnOtherBoards(
  transaction: DatabaseTransaction,
  auditLog: AuditLog,
  { account, actor, now }: { readonly account: Id; readonly actor: Id; readonly now: Date },
): Promise<Id[]> {
  const boards = await transaction
    .selectFrom('board')
    .select('id')
    .where('id', 'in', linksOnOtherBoards(transaction, account, now).select('link.board_id'))
    // Locked in the same order everywhere, so that two changes cannot wait for each other.
    .orderBy('id')
    .forNoKeyUpdate()
    .execute();
  const links = await linksOnOtherBoards(transaction, account, now)
    .select(['link.id', 'link.access_right as right', 'link.board_id as board'])
    .execute();
  if (links.length === 0) return [];
  const ids = links.map(({ id }) => id);
  await transaction
    .updateTable('share_link')
    .set({ revoked_at: now })
    .where('id', 'in', ids)
    .execute();
  const boardIds = boards.map(({ id }) => id);
  await transaction
    .updateTable('board')
    .set((builder) => ({ access_version: builder('access_version', '+', 1) }))
    .where('id', 'in', boardIds)
    .execute();
  for (const { id, right, board } of links) {
    await auditLog.record(transaction, {
      actor,
      action: 'link.revoked',
      target: { type: 'link', id },
      before: right,
    });
    await recordEvent(transaction, board, { kind: 'link_revoked' }, { by: actor, at: now });
  }
  return boardIds;
}

/**
 * Valid links somebody has created. The own boards of the person are handed over or deleted, those of
 * teams stay.
 */
function linksOnOtherBoards(database: Database, account: Id, now: Date) {
  return database
    .selectFrom('share_link as link')
    .innerJoin('board', 'board.id', 'link.board_id')
    .where('link.created_by', '=', account)
    .where('board.owner_id', 'is distinct from', account)
    .where('link.revoked_at', 'is', null)
    .where(endOf('link'), '>', now);
}
