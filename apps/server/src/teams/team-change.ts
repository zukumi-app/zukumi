import { Inject, Injectable } from '@nestjs/common';
import { isGuest, type Id, type TeamRole } from '@zukumi/model';
import { isAdministrator } from '../identity/roles.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';

/** What somebody may do with a team, in ascending order. */
export type TeamAction = 'see' | 'work' | 'manage';

export interface Standing {
  /** `null` for the administration of the organization, from outside the team. */
  readonly role: TeamRole | null;
  readonly isAdministrator: boolean;
}

/** The way for every change of a team: lock it, check the role, write. */
@Injectable()
export class TeamChange {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  /** For people from outside, the team does not exist. */
  async require(
    { person, organization, role: ownRole }: Session,
    team: Id,
    action: TeamAction,
    database: Database = this.database,
  ): Promise<Standing> {
    const found = await database
      .selectFrom('team')
      .leftJoin('team_member as member', (join) =>
        join.onRef('member.team_id', '=', 'team.id').on('member.account_id', '=', person.id),
      )
      .select('member.role')
      .where('team.id', '=', team)
      .where('team.organization_id', '=', organization)
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    const standing = { role: found.role, isAdministrator: isAdministrator(ownRole) };
    if (standing.role === null && !standing.isAdministrator)
      throw new ProblemException('not_found');
    if (!mayDo(standing, action)) throw new ProblemException('forbidden');
    return standing;
  }

  /** For what guests of the organization do not get to see, although they are in the team. */
  async requireInsider(session: Session, team: Id): Promise<void> {
    await this.require(session, team, 'see');
    if (isGuest(session.role)) throw new ProblemException('forbidden');
  }

  async run<T>(
    session: Session,
    team: Id,
    action: TeamAction,
    write: (transaction: DatabaseTransaction, standing: Standing) => Promise<T>,
    { isEnding = false } = {},
  ): Promise<T> {
    return this.database.transaction().execute(async (transaction) => {
      const row = transaction.selectFrom('team').select('id').where('id', '=', team);
      // Whoever brings a board along or moves it within the team waits here as well.
      await (isEnding ? row.forUpdate() : row.forNoKeyUpdate()).execute();
      return write(transaction, await this.require(session, team, action, transaction));
    });
  }
}

function mayDo({ role, isAdministrator }: Standing, action: TeamAction): boolean {
  if (isAdministrator || role === 'owner' || role === 'admin') return true;
  return action === 'see' || (action === 'work' && role === 'member');
}
