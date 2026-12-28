import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { limits, type Id } from '@zukumi/model';
import type { Team, TeamCreate, TeamPatch } from '@zukumi/model/service';
import { isAdministrator } from '../identity/roles.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { TeamChange } from './team-change.ts';
import { chosenLook } from './team-look.ts';
import { Inject } from '../inject.ts';

const byName = inNameOrder('team.name');

@Injectable()
export class Teams {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly changes: TeamChange;
  private readonly audit: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(TeamChange) changes: TeamChange,
    @Inject(AuditLog) audit: AuditLog,
  ) {
    this.database = database;
    this.clock = clock;
    this.changes = changes;
    this.audit = audit;
  }

  /** The own teams. The administration can also ask for those of everybody. */
  async list({ person, organization, role }: Session, isForAll: boolean): Promise<Team[]> {
    if (isForAll && !isAdministrator(role)) throw new ProblemException('forbidden');
    const rows = await this.teamsFor(person.id)
      .where('team.organization_id', '=', organization)
      .$if(!isForAll, (query) => query.where('member.role', 'is not', null))
      .orderBy(byName)
      .orderBy('team.id')
      .execute();
    return rows.map(shownTeam);
  }

  async find(session: Session, team: Id): Promise<Team> {
    await this.changes.require(session, team, 'see');
    const row = await this.teamsFor(session.person.id)
      .where('team.id', '=', team)
      .executeTakeFirstOrThrow();
    return shownTeam(row);
  }

  /** Whoever creates a team owns it. */
  async create({ person, organization, role }: Session, look: TeamCreate): Promise<Team> {
    if (role === 'guest' || role === 'link_guest') throw new ProblemException('forbidden');
    const team = { id: randomUUID(), ...look };
    await this.database.transaction().execute(async (transaction) => {
      // Others may be creating a team as well, and together they must not exceed the limit.
      await transaction
        .selectFrom('organization')
        .select('id')
        .where('id', '=', organization)
        .forNoKeyUpdate()
        .execute();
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
    const { icon = null, ...basics } = team;
    return { ...basics, ...chosenLook({ icon, logo: null }), role: 'owner' };
  }

  async change(session: Session, team: Id, look: TeamPatch): Promise<Team> {
    await this.changes.run(session, team, 'manage', async (transaction) => {
      if (Object.keys(look).length === 0) return;
      // Tabs of the first version only know the sign, and want to see the one they choose.
      const changed = look.sign === undefined ? look : { icon: null, ...look };
      await transaction.updateTable('team').set(changed).where('id', '=', team).execute();
    });
    return this.find(session, team);
  }

  /** Boards in the trash count as well, because somebody may want them back. */
  async delete(session: Session, team: Id): Promise<void> {
    await this.changes.run(session, team, { toEnd: 'manage' }, async (transaction) => {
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
    });
  }

  private teamsFor(reader: Id) {
    return this.database
      .selectFrom('team')
      .leftJoin('team_member as member', (join) =>
        join.onRef('member.team_id', '=', 'team.id').on('member.account_id', '=', reader),
      )
      .leftJoin('team_logo as logo', 'logo.team_id', 'team.id')
      .select([
        'team.id',
        'team.name',
        'team.color',
        'team.sign',
        'team.icon',
        'logo.id as logo',
        'member.role',
      ]);
  }
}

function shownTeam({
  icon,
  logo,
  ...team
}: Omit<Team, 'icon' | 'logo'> & { icon: string | null; logo: Id | null }): Team {
  return { ...team, ...chosenLook({ icon, logo }) };
}
