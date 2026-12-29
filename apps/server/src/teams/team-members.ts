import { Injectable } from '@nestjs/common';
import { isGuest, limits, type Id, type TeamRole } from '@zukumi/model';
import type { TeamLeaving, TeamMembers as MemberList } from '@zukumi/model/service';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { requireAllowedDomain } from '../access/allowed-domains.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { recordEvent } from '../events/record-event.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { TeamChange, type Standing } from './team-change.ts';
import { Inject } from '../inject.ts';

@Injectable()
export class TeamMembers {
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

  /** Guests of the organization only learn who works on their boards with them. */
  async list(session: Session, team: Id): Promise<MemberList> {
    await this.changes.requireInsider(session, team);
    const rows = await this.database
      .selectFrom('team_member as member')
      .innerJoin('account', 'account.id', 'member.account_id')
      .select([
        'account.id',
        'account.display_name as name',
        'account.color',
        shownPicture('account.id').as('picture'),
        'member.role',
      ])
      .where('member.team_id', '=', team)
      .orderBy(inNameOrder('account.display_name'))
      .orderBy('account.id')
      .execute();
    return { members: rows.map(({ role, ...account }) => ({ person: accountRef(account), role })) };
  }

  async put(session: Session, team: Id, account: Id, role: TeamRole): Promise<void> {
    await this.changes.run(session, team, 'manage', async (transaction, standing) => {
      const before = await roleOf(transaction, team, account);
      if (before === role) return;
      refuseEntryWithoutReason(session, standing, account);
      requireOwner(standing, before, role);
      if (before === null) await requireRoom(transaction, team);
      await requireFittingAccount(transaction, session, account, role);
      if (before === 'owner') await requireAnotherOwner(transaction, team, account);
      // Guests of a team have no access through it yet.
      if (before === null || before === 'guest') await requireAllowedDomain(transaction, account);
      await transaction
        .insertInto('team_member')
        .values({ team_id: team, account_id: account, role })
        .onConflict((conflict) => conflict.columns(['team_id', 'account_id']).doUpdateSet({ role }))
        .execute();
      await raiseAccessVersions(transaction, (board) => board('team_id', '=', team));
      await this.record(transaction, session, { team, account, before, after: role });
    });
  }

  /**
   * Everybody may leave. What the person was given at single boards and projects ends as well, but bans
   * stay. Otherwise somebody could lift a ban by leaving and come back through a link.
   */
  async remove(session: Session, team: Id, account: Id): Promise<void> {
    const action = session.person.id === account ? 'see' : 'manage';
    await this.changes.run(session, team, action, async (transaction, standing) => {
      const before = await roleOf(transaction, team, account);
      if (before === null) throw new ProblemException('not_found');
      if (session.person.id !== account) requireOwner(standing, before);
      if (before === 'owner') await requireAnotherOwner(transaction, team, account);
      await transaction
        .deleteFrom('team_member')
        .where('team_id', '=', team)
        .where('account_id', '=', account)
        .execute();
      // Locks the boards before the entries, like everybody who changes the access to a board.
      await raiseAccessVersions(transaction, (board) => board('team_id', '=', team));
      const boards = await transaction
        .deleteFrom('board_access')
        .where('account_id', '=', account)
        .where('access_right', '<>', 'none')
        .where('board_id', 'in', (query) =>
          query.selectFrom('board').select('id').where('team_id', '=', team),
        )
        .returning(['board_id as board', 'access_right as right'])
        .execute();
      const origin = { by: session.person.id, at: this.clock.now(), subject: account };
      for (const { board } of boards) {
        await recordEvent(transaction, board, { kind: 'access_changed', right: null }, origin);
      }
      const projects = await transaction
        .deleteFrom('project_access')
        .where('account_id', '=', account)
        .where('access_right', '<>', 'none')
        .where('project_id', 'in', (query) =>
          query.selectFrom('project').select('id').where('team_id', '=', team),
        )
        .returning(['project_id as project', 'access_right as right'])
        .execute();
      const rights = [
        ...boards.map(({ board: id, right }) => ({ type: 'board', id, right }) as const),
        ...projects.map(({ project: id, right }) => ({ type: 'project', id, right }) as const),
      ];
      if (rights.length > 0) {
        await this.audit.record(transaction, {
          actor: session.person.id,
          action: 'team.rights_removed',
          target: { type: 'team', id: team },
          before: { person: account, rights },
        });
      }
      await this.record(transaction, session, { team, account, before, after: null });
    });
  }

  /**
   * What ends if the person leaves, to be shown before. Guests of the organization do not learn the
   * names of projects, not even of those they have a right at.
   */
  async leaving(session: Session, team: Id, account: Id): Promise<TeamLeaving> {
    await this.changes.require(session, team, session.person.id === account ? 'see' : 'manage');
    const boards = await this.database
      .selectFrom('board_access as entry')
      .innerJoin('board', 'board.id', 'entry.board_id')
      .select(['board.id', 'board.name', 'entry.access_right as right'])
      .where('board.team_id', '=', team)
      .where('entry.account_id', '=', account)
      .where('entry.access_right', '<>', 'none')
      .orderBy('board.name')
      .orderBy('board.id')
      .execute();
    if (isGuest(session.role)) return { boards, projects: [] };
    const projects = await this.database
      .selectFrom('project_access as entry')
      .innerJoin('project', 'project.id', 'entry.project_id')
      .select(['project.id', 'project.name', 'entry.access_right as right'])
      .where('project.team_id', '=', team)
      .where('entry.account_id', '=', account)
      .where('entry.access_right', '<>', 'none')
      .orderBy('project.name')
      .orderBy('project.id')
      .execute();
    return { boards, projects };
  }

  private async record(
    transaction: DatabaseTransaction,
    { person }: Session,
    {
      team,
      account,
      before,
      after,
    }: {
      readonly team: Id;
      readonly account: Id;
      readonly before: TeamRole | null;
      readonly after: TeamRole | null;
    },
  ): Promise<void> {
    await this.audit.record(transaction, {
      actor: person.id,
      action: 'team.member_changed',
      target: { type: 'team', id: team },
      before: { person: account, value: before },
      after: { person: account, value: after },
    });
  }
}

async function roleOf(transaction: Database, team: Id, account: Id): Promise<TeamRole | null> {
  const member = await transaction
    .selectFrom('team_member')
    .select('role')
    .where('team_id', '=', team)
    .where('account_id', '=', account)
    .executeTakeFirst();
  return member?.role ?? null;
}

/** Otherwise the administration could open every board without giving a reason. */
function refuseEntryWithoutReason({ person }: Session, { role }: Standing, account: Id): void {
  if (role === null && person.id === account) throw new ProblemException('forbidden');
}

/** Only owners decide about owners. */
function requireOwner(
  { role, isAdministrator }: Standing,
  ...affected: readonly (TeamRole | null)[]
): void {
  if (role === 'owner' || isAdministrator) return;
  if (affected.includes('owner')) throw new ProblemException('forbidden');
}

/** Holds on to the others, because the administration may be making one of them a guest. */
async function requireAnotherOwner(transaction: Database, team: Id, account: Id): Promise<void> {
  const others = await transaction
    .selectFrom('team_member')
    .select('account_id')
    .where('team_id', '=', team)
    .where('role', '=', 'owner')
    .where('account_id', '<>', account)
    .orderBy('account_id')
    .forShare()
    .execute();
  if (others.length === 0) throw new ProblemException('last_owner');
}

async function requireRoom(transaction: Database, team: Id): Promise<void> {
  const { count } = await transaction
    .selectFrom('team_member')
    .select((builder) => builder.fn.countAll<number>().as('count'))
    .where('team_id', '=', team)
    .executeTakeFirstOrThrow();
  if (count >= limits.membersPerTeam) throw new ProblemException('quota_exceeded');
}

/** Guests of the organization are guests in every team. Waits for whoever changes the role just now. */
async function requireFittingAccount(
  transaction: Database,
  { organization }: Session,
  account: Id,
  role: TeamRole,
): Promise<void> {
  const found = await transaction
    .selectFrom('account')
    .select('role')
    .where('id', '=', account)
    .where('organization_id', '=', organization)
    .where('blocked_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (found === undefined) throw new ProblemException('not_found');
  if (found.role === 'guest' && role !== 'guest') throw new ProblemException('invalid_request');
}
