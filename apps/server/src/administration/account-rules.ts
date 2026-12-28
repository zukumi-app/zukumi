import type { Id, Role } from '@zukumi/model';
import type { AccountRow } from '@zukumi/model/service';
import { raiseAccessVersions } from '../access/access-versions.ts';
import type { DatabaseTransaction } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';

export interface ManagedAccount {
  readonly role: Role;
  readonly blockedAt: Date | null;
  readonly deletionAt: Date | null;
}

/** Role and state of an account count for every board it belongs to. */
export async function noteChangedAccount(
  transaction: DatabaseTransaction,
  account: Id,
  { isAdministrationAffected = false } = {},
): Promise<void> {
  await raiseAccessVersions(transaction, (board) =>
    board.or([
      board('board.owner_id', '=', account),
      board(
        'board.id',
        'in',
        board.selectFrom('board_access').select('board_id').where('account_id', '=', account),
      ),
      // The administration has access to the boards of all teams.
      isAdministrationAffected
        ? board('board.team_id', 'is not', null)
        : board(
            'board.team_id',
            'in',
            board.selectFrom('team_member').select('team_id').where('account_id', '=', account),
          ),
      board(
        'board.project_id',
        'in',
        board.selectFrom('project_access').select('project_id').where('account_id', '=', account),
      ),
      // Whoever is there through a link or for a reason may be changing something at this moment.
      board(
        'board.id',
        'in',
        board
          .selectFrom('share_link')
          .innerJoin('share_link_use as use', 'use.link_id', 'share_link.id')
          .select('share_link.board_id')
          .where('use.account_id', '=', account),
      ),
      board(
        'board.id',
        'in',
        board.selectFrom('admin_visit').select('board_id').where('account_id', '=', account),
      ),
    ]),
  );
}

/**
 * Guests of the organization are guests in every team, but no team may lose its last owner. Locks the
 * memberships and not the teams, because whoever changes a team holds its lock and waits for the account.
 */
export async function makeGuestInTeams(
  transaction: DatabaseTransaction,
  account: Id,
): Promise<void> {
  const owned = await transaction
    .selectFrom('team_member')
    .select('team_id as team')
    .where('account_id', '=', account)
    .where('role', '=', 'owner')
    .orderBy('team_id')
    .forNoKeyUpdate()
    .execute();
  // Only now it is certain who else has just left.
  const others = await transaction
    .selectFrom('team_member')
    .select('team_id as team')
    .where('team_id', 'in', (query) =>
      query.selectFrom('team_member').select('team_id').where('account_id', '=', account),
    )
    .where('role', '=', 'owner')
    .where('account_id', '<>', account)
    .orderBy('team_id')
    .orderBy('account_id')
    .forShare()
    .execute();
  const teamsWithOthers = new Set(others.map(({ team }) => team));
  if (owned.some(({ team }) => !teamsWithOthers.has(team))) {
    throw new ProblemException('last_owner');
  }
  await transaction
    .updateTable('team_member')
    .set({ role: 'guest' })
    .where('account_id', '=', account)
    .execute();
}

export async function requireAnotherOwner(
  transaction: DatabaseTransaction,
  { organization }: Session,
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
  if (other === undefined) throw new ProblemException('last_owner');
}

/** An administrator must not be able to become an owner or to push one out. */
export function requireOwner(actor: Role, ...affected: readonly Role[]): void {
  if (actor !== 'owner' && affected.includes('owner')) throw new ProblemException('forbidden');
}

/** Otherwise somebody could lock the last owner out by mistake. */
export function refuseOwnAccount({ person }: Session, account: Id): void {
  if (person.id === account) throw new ProblemException('invalid_request');
}

export function stateOf({
  blockedAt,
  deletionAt,
}: Pick<ManagedAccount, 'blockedAt' | 'deletionAt'>): AccountRow['state'] {
  if (deletionAt !== null) return 'deleting';
  return blockedAt === null ? 'active' : 'blocked';
}
