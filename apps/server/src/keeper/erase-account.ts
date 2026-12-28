import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import { AuditLog } from '../audit/audit-log.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { OrderRefused } from './deletion-order.ts';

/** Tables that name a person without referring to the account, because guests appear there too. */
const tablesOfPeople = [
  'board_facilitator',
  'comment_read',
  'notification',
  'presenter_note',
  'vote_choice',
  'vote_done',
] as const;

export interface ErasedAccounts {
  readonly erased: number;
  readonly failures: readonly unknown[];
}

/** Deletes the accounts whose time has come. One that fails does not keep the others from it. */
export async function eraseDueAccounts(database: Database, now: Date): Promise<ErasedAccounts> {
  const due = await database
    .selectFrom('account')
    .select('id')
    .where('deletion_at', '<=', now)
    .orderBy('deletion_at')
    .execute();
  let erased = 0;
  const failures: unknown[] = [];
  for (const { id } of due) {
    try {
      const isGone = await database
        .transaction()
        .execute((transaction) => eraseAccount(transaction, id, now));
      if (isGone) erased += 1;
    } catch (failure) {
      failures.push(failure);
    }
  }
  return { erased, failures };
}

/**
 * Removes an account with the personal boards. On boards of others only the id stays, and links the
 * person has created there remain valid. Tells whether the account is gone, because somebody may have
 * taken the deletion back at the last moment.
 */
async function eraseAccount(
  transaction: DatabaseTransaction,
  account: Id,
  now: Date,
): Promise<boolean> {
  // Whoever takes the deletion back or hands a board over holds the same lock.
  const stored = await transaction
    .selectFrom('account')
    .select(['organization_id as organization', 'role'])
    .where('id', '=', account)
    .where('blocked_at', 'is not', null)
    .where('deletion_at', '<=', now)
    .forUpdate()
    .executeTakeFirst();
  if (stored === undefined) return false;
  if (stored.role === 'owner') await requireAnotherOwner(transaction, stored.organization, account);
  await requireOtherTeamOwners(transaction, account);

  const boards = await transaction
    .selectFrom('board')
    .select('id')
    .where('owner_id', '=', account)
    .orderBy('id')
    .forUpdate()
    .execute();
  await removeTraces(transaction, account);
  // Everything that refers to the account goes with it, also the personal boards.
  await transaction.deleteFrom('account').where('id', '=', account).execute();
  await new AuditLog({ now: () => now }).record(transaction, {
    actor: null,
    action: 'account.deleted',
    target: { type: 'account', id: account },
  });

  await orderErasure(
    transaction,
    boards.map(({ id }) => id),
    now,
  );
  return true;
}

/** Where the person appears without a reference that would delete it. Only the id stays. */
async function removeTraces(transaction: DatabaseTransaction, account: Id): Promise<void> {
  for (const table of tablesOfPeople) {
    await sql`delete from ${sql.table(table)} where person_id = ${account}`.execute(transaction);
  }
  await transaction
    .updateTable('workshop')
    .set({ moderator_id: null, moderator_seen_at: null })
    .where('moderator_id', '=', account)
    .execute();
  await transaction
    .insertInto('former_person')
    .values({ id: account, kind: 'member' })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

/** The pictures can only go when nothing can be undone any more. The orders make sure they do. */
async function orderErasure(
  transaction: DatabaseTransaction,
  boards: readonly Id[],
  now: Date,
): Promise<void> {
  if (boards.length === 0) return;
  await transaction
    .insertInto('deletion_order')
    .values(
      boards.map((id) => ({
        id: randomUUID(),
        kind: 'board' as const,
        target: id,
        board_id: id,
        ordered_at: now,
      })),
    )
    .execute();
}

/** The server has checked this with the order, but the other owners may have left the team since. */
async function requireOtherTeamOwners(
  transaction: DatabaseTransaction,
  account: Id,
): Promise<void> {
  // Whoever changes the members holds the same lock.
  await sql`
    select from team where id in (
      select team_id from team_member where account_id = ${account} and role = 'owner'
    )
    order by id
    for update
  `.execute(transaction);
  const { rows } = await sql`
    select from team_member as own
    where own.account_id = ${account} and own.role = 'owner' and not exists (
      select from team_member as other
      where other.team_id = own.team_id and other.role = 'owner' and other.account_id <> ${account}
    )
    limit 1
  `.execute(transaction);
  if (rows.length > 0) throw new OrderRefused('last_team_owner');
}

/** An organization without an owner could not be managed by anybody any more. */
async function requireAnotherOwner(
  transaction: DatabaseTransaction,
  organization: Id,
  account: Id,
): Promise<void> {
  const other = await transaction
    .selectFrom('account')
    .select('id')
    .where('organization_id', '=', organization)
    .where('role', '=', 'owner')
    .where('blocked_at', 'is', null)
    .where('id', '<>', account)
    .limit(1)
    .executeTakeFirst();
  if (other === undefined) throw new OrderRefused('last_owner');
}
