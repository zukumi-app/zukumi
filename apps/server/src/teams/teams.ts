import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { limits, type Id, type Team, type TeamCreate, type TeamPatch } from '@zukumi/model';
import { isAdministrator } from '../identity/roles.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { TeamChange } from './team-change.ts';

const byName = inNameOrder('team.name');

@Injectable()
export class Teams {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TeamChange) private readonly changes: TeamChange,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  /** The own teams. The administration can also ask for those of everybody. */
  async list({ person, organization, role }: Session, isForAll: boolean): Promise<Team[]> {
    if (isForAll && !isAdministrator(role)) throw new ProblemException('forbidden');
    return this.teamsFor(person.id)
      .where('team.organization_id', '=', organization)
      .$if(!isForAll, (query) => query.where('member.role', 'is not', null))
      .orderBy(byName)
      .orderBy('team.id')
      .execute();
  }

  async find(session: Session, team: Id): Promise<Team> {
    await this.changes.require(session, team, 'see');
    return this.teamsFor(session.person.id).where('team.id', '=', team).executeTakeFirstOrThrow();
  }

  /** Whoever creates a team owns it. */
  async create({ person, organization, role }: Session, look: TeamCreate): Promise<Team> {
    if (role === 'guest' || role === 'link_guest') throw new ProblemException('forbidden');
    const team = { id: randomUUID(), ...look };
    await this.database.transaction().execute(async (transaction) => {
      // The administration may be making the person a guest at this moment.
      const creator = await transaction
        .selectFrom('account')
        .select('role')
        .where('id', '=', person.id)
        .where('blocked_at', 'is', null)
        .forShare()
        .executeTakeFirst();
      if (creator === undefined || creator.role === 'guest') {
        throw new ProblemException('forbidden');
      }
      const { count } = await transaction
        .selectFrom('team')
        .select((builder) => builder.fn.countAll<number>().as('count'))
        .where('organization_id', '=', organization)
        .executeTakeFirstOrThrow();
      if (count >= limits.teamsPerOrganization) throw new ProblemException('quota_exceeded');
      await transaction
        .insertInto('team')
        .values({ ...team, organization_id: organization, created_at: this.clock.now() })
        .execute();
      await transaction
        .insertInto('team_member')
        .values({ team_id: team.id, account_id: person.id, role: 'owner' })
        .execute();
      await this.audit.record(transaction, {
        actor: person.id,
        action: 'team.created',
        target: { type: 'team', id: team.id },
      });
    });
    return { ...team, role: 'owner' };
  }

  async change(session: Session, team: Id, look: TeamPatch): Promise<Team> {
    await this.changes.run(session, team, 'manage', async (transaction) => {
      if (Object.keys(look).length === 0) return;
      await transaction.updateTable('team').set(look).where('id', '=', team).execute();
    });
    return this.find(session, team);
  }

  /** Boards in the trash count as well, because somebody may want them back. */
  async delete(session: Session, team: Id): Promise<void> {
    await this.changes.run(
      session,
      team,
      'manage',
      async (transaction) => {
        const board = await transaction
          .selectFrom('board')
          .select('id')
          .where('team_id', '=', team)
          .limit(1)
          .executeTakeFirst();
        if (board !== undefined) throw new ProblemException('team_not_empty');
        await transaction.deleteFrom('team').where('id', '=', team).execute();
        await this.audit.record(transaction, {
          actor: session.person.id,
          action: 'team.deleted',
          target: { type: 'team', id: team },
        });
      },
      { isEnding: true },
    );
  }

  private teamsFor(reader: Id) {
    return this.database
      .selectFrom('team')
      .leftJoin('team_member as member', (join) =>
        join.onRef('member.team_id', '=', 'team.id').on('member.account_id', '=', reader),
      )
      .select(['team.id', 'team.name', 'team.color', 'team.sign', 'member.role']);
  }
}
