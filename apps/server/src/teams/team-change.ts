import { Injectable } from '@nestjs/common';
import { isGuest, type Id, type TeamRole } from '@zukumi/model';
import { isAdministrator } from '../identity/roles.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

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
  private readonly database: Database;

  constructor(@Inject(DATABASE) database: Database) {
    this.database = database;
  }

  /**
   * For people from outside, the team does not exist. Reads the account again, because the session is from
   * before the wait for the lock.
   */
  async require(
    { person, organization }: Pick<Session, 'person' | 'organization'>,
    team: Id,
    action: TeamAction,
    database: Database = this.database,
  ): Promise<Standing> {
    const found = await database
      .selectFrom('team')
      .leftJoin('team_member as member', (join) =>
        join.onRef('member.team_id', '=', 'team.id').on('member.account_id', '=', person.id),
      )
      .innerJoin('account', (join) => join.on('account.id', '=', person.id))
      .select(['member.role', 'account.role as ownRole'])
      .where('team.id', '=', team)
      .where('team.organization_id', '=', organization)
      .where('account.blocked_at', 'is', null)
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    const standing = { role: found.role, isAdministrator: isAdministrator(found.ownRole) };
    if (standing.role === null && !standing.isAdministrator)
      throw new ProblemException('not_found');
    if (!mayDo(standing, action)) throw new ProblemException('forbidden');
    return standing;
  }

  /** For what guests of the organization do not get to see, although they are in the team. */
  async requireInsider(session: Session, team: Id): Promise<Standing> {
    const standing = await this.require(session, team, 'see');
    if (isGuest(session.role)) throw new ProblemException('forbidden');
    return standing;
  }

  async run<T>(
    session: Session,
    team: Id,
    action: TeamAction | { readonly toEnd: TeamAction },
    write: (transaction: DatabaseTransaction, standing: Standing) => Promise<T>,
  ): Promise<T> {
    const isEnding = typeof action !== 'string';
    const needed = isEnding ? action.toEnd : action;
    return this.database.transaction().execute(async (transaction) => {
      const row = transaction.selectFrom('team').select('id').where('id', '=', team);
      // Whoever brings a board along or moves it within the team waits here as well.
      await (isEnding ? row.forUpdate() : row.forNoKeyUpdate()).execute();
      return write(transaction, await this.require(session, team, needed, transaction));
    });
  }
}

export function mayDo(
  { role, isAdministrator: administers }: Standing,
  action: TeamAction,
): boolean {
  if (administers || role === 'owner' || role === 'admin') return true;
  return action === 'see' || (action === 'work' && role === 'member');
}
