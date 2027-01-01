import { inNameOrder } from '../database/name-order.ts';
import type { Id } from '@zukumi/model';
import type { Belongings } from '@zukumi/model/service';
import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { isAllowed } from '../access/allowed-domains.ts';
import type { Database } from '../database/database.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import { endOf } from '../sharing/link-state.ts';

/** Boards of an account, each with everybody who could take it over. */
export async function personalBoards(
  database: Database,
  account: Id,
): Promise<Belongings['sharedBoards']> {
  const boards = await database
    .selectFrom('board')
    .select((board) => [
      'board.id as board',
      sql<string | null>`to_char(board.last_used_month, 'YYYY-MM')`.as('lastUsedMonth'),
      jsonArrayFrom(
        board
          .selectFrom('board_access')
          .innerJoin('account', 'account.id', 'board_access.account_id')
          .select([
            'account.id',
            'account.display_name as name',
            'account.color',
            shownPicture('account.id').as('picture'),
          ])
          .whereRef('board_access.board_id', '=', 'board.id')
          // Some are named there only to keep them out.
          .where('board_access.access_right', '<>', 'none')
          .where('account.blocked_at', 'is', null)
          // Guests work on boards of others and own none.
          .where('account.role', '<>', 'guest')
          .orderBy(byName)
          .orderBy('account.id'),
      ).as('people'),
    ])
    .where('board.owner_id', '=', account)
    .orderBy('board.id')
    .execute();
  return boards.map(({ people, ...board }) => ({ ...board, people: people.map(accountRef) }));
}

/** Also those in the trash, because others with full access could still bring them back. */
export async function countBoardsUsedByOthers(
  database: Database,
  account: Id,
  now: Date,
): Promise<number> {
  const { count } = await database
    .selectFrom('board')
    .select((board) => board.fn.countAll<number>().as('count'))
    .where('owner_id', '=', account)
    .where((board) =>
      board.or([
        board.exists(
          board
            .selectFrom('board_access')
            .select('account_id')
            .whereRef('board_access.board_id', '=', 'board.id')
            .where('board_access.access_right', '<>', 'none'),
        ),
        board.exists(
          board
            .selectFrom('share_link')
            .select('share_link.id')
            .whereRef('share_link.board_id', '=', 'board.id')
            .where('revoked_at', 'is', null)
            .where(endOf('share_link'), '>', now),
        ),
      ]),
    )
    .executeTakeFirstOrThrow();
  return count;
}

/** Teams that would be left without an owner. */
export async function teamsOwnedAlone(
  database: Database,
  account: Id,
): Promise<Belongings['teams']> {
  const teams = await database
    .selectFrom('team')
    .innerJoin('team_member as own', 'own.team_id', 'team.id')
    .select((team) => [
      'team.id',
      'team.name',
      jsonArrayFrom(
        team
          .selectFrom('team_member as member')
          .innerJoin('account', 'account.id', 'member.account_id')
          .innerJoin('organization', 'organization.id', 'account.organization_id')
          .select([
            'account.id',
            'account.display_name as name',
            'account.color',
            shownPicture('account.id').as('picture'),
          ])
          .whereRef('member.team_id', '=', 'team.id')
          .where('member.account_id', '<>', account)
          .where(mayOwnTeam)
          .orderBy(byName)
          .orderBy('account.id'),
      ).as('people'),
    ])
    .where('own.account_id', '=', account)
    .where('own.role', '=', 'owner')
    .where((team) =>
      team.not(
        team.exists(
          team
            .selectFrom('team_member as other')
            .select('other.account_id')
            .whereRef('other.team_id', '=', 'team.id')
            .where('other.role', '=', 'owner')
            .where('other.account_id', '<>', account),
        ),
      ),
    )
    .orderBy('team.name')
    .orderBy('team.id')
    .execute();
  return teams.map(({ id, name, people }) => ({
    team: { id, name },
    people: people.map(accountRef),
  }));
}

/** Guests of the team have no access through it yet, so their domain has to be allowed. */
const mayOwnTeam = sql<boolean>`(
  account.blocked_at is null
  and account.role <> 'guest'
  and (member.role <> 'guest' or ${isAllowed(sql.ref('account.email'))})
)`;

/** Same order for every language, so that the pages of a list fit together. */
export const byName = inNameOrder('account.display_name');
