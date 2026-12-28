import type { Id, Right } from '@zukumi/model';
import type { PlaceChange } from '@zukumi/model/service';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';

/** What members of a team may do on a board that is new there, until somebody changes it. */
const firstMemberDefault = 'edit';

/** Columns of the board that say where it is. */
export interface PlaceColumns {
  readonly owner_id: Id | null;
  readonly team_id: Id | null;
  readonly project_id: Id | null;
  readonly member_default: Right | null;
}

/**
 * The team must not disappear before the board is in it, and no member may leave meanwhile. Otherwise the
 * access of whoever brings the board would outlast the membership. Comes before the lock of the board.
 */
export async function holdTeamOf(
  transaction: Database,
  choice: PlaceChange | undefined,
): Promise<void> {
  if (choice?.type !== 'team') return;
  await transaction
    .selectFrom('team')
    .select('id')
    .where('id', '=', choice.team)
    .forShare()
    .execute();
}

/** Checks that the person works in the team, which has to be held already. */
export async function placeColumnsFor(
  transaction: Database,
  person: Id,
  choice: PlaceChange | undefined,
): Promise<PlaceColumns> {
  if (choice === undefined || choice.type === 'personal') {
    return { owner_id: person, team_id: null, project_id: null, member_default: null };
  }
  const { team, project, memberDefault = firstMemberDefault } = choice;
  const found = await transaction
    .selectFrom('team_member')
    .select('role')
    .where('team_id', '=', team)
    .where('account_id', '=', person)
    .executeTakeFirst();
  if (found === undefined) throw new ProblemException('not_found');
  if (found.role === 'guest') throw new ProblemException('forbidden');
  if (project !== null) {
    const inTeam = await transaction
      .selectFrom('project')
      .select('id')
      .where('id', '=', project)
      .where('team_id', '=', team)
      .forKeyShare()
      .executeTakeFirst();
    if (inTeam === undefined) throw new ProblemException('not_found');
  }
  return {
    owner_id: null,
    team_id: team,
    project_id: project,
    member_default: memberDefault,
  };
}

export async function giveFullAccess(transaction: Database, board: Id, account: Id): Promise<void> {
  await transaction
    .insertInto('board_access')
    .values({ board_id: board, account_id: account, access_right: 'full' })
    .onConflict((conflict) =>
      conflict.columns(['board_id', 'account_id']).doUpdateSet({ access_right: 'full' }),
    )
    .execute();
}
