import { Injectable } from '@nestjs/common';
import { isGuest, limits, type Id, type TeamRole } from '@zukumi/model';
import type { TeamLeaving, TeamMembers as MemberList } from '@zukumi/model/service';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { requireAllowedDomain } from '../access/allowed-domains.ts';
import { BoardAccess } from '../access/board-access.ts';
import { forgetUnusedNotices } from '../access/unused-notice.ts';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { recordEvent } from '../events/record-event.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { mayDo, TeamChange, type Standing } from './team-change.ts';
import { needsOf } from '../needs.ts';

interface TeamMembersNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly changes: TeamChange;
  readonly audit: AuditLog;
}

export const teamMembersNeeds = needsOf<TeamMembersNeeds>('TeamMembers', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  changes: TeamChange,
  audit: AuditLog,
});

@Injectable()
export class TeamMembers {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly changes: TeamChange;
  private readonly audit: AuditLog;

  constructor(
    @teamMembersNeeds.injected
    { database, clock, access, changes, audit }: TeamMembersNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.changes = changes;
    this.audit = audit;
  }

  /** Guests of the organization only learn who works on their boards with them. */
  async list(session: Session, team: Id): Promise<MemberList> {
    const standing = await this.changes.requireInsider(session, team);
    const guests = mayDo(standing, 'manage') ? await guestsOf(this.database, session) : [];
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
    return {
      members: rows.map(({ role, ...account }) => ({ person: accountRef(account), role })),
      guests,
    };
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
      if (role === 'owner') await forgetUnusedNotices(transaction, team);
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
    const { boards, staying } = await this.boardsAfterLeaving(team, account);
    if (isGuest(session.role)) return { boards, projects: [], staying };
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
    return { boards, projects, staying };
  }

  /** A link the person has used goes on counting, with or without an entry at the board. */
  private async boardsAfterLeaving(
    team: Id,
    account: Id,
  ): Promise<Pick<TeamLeaving, 'boards' | 'staying'>> {
    const found = await this.database
      .selectFrom('board')
      .leftJoin('board_access as entry', (join) =>
        join.onRef('entry.board_id', '=', 'board.id').on('entry.account_id', '=', account),
      )
      .select(['board.id', 'board.name', 'entry.access_right as entry'])
      .where('board.team_id', '=', team)
      .where((board) =>
        board.or([
          board('entry.access_right', 'is not', null),
          board(
            'board.id',
            'in',
            board
              .selectFrom('share_link')
              .innerJoin('share_link_use as use', 'use.link_id', 'share_link.id')
              .select('share_link.board_id')
              .where('use.account_id', '=', account),
          ),
        ]),
      )
      .orderBy('board.name')
      .orderBy('board.id')
      .execute();
    const rights = await this.access.rightsAfterLeaving(
      found.map(({ id }) => id),
      account,
    );
    const after = found.map(({ id, name, entry }) => {
      const right = rights.get(id) ?? 'none';
      return { id, name, entry: entry ?? 'none', right };
    });
    return {
      boards: after.flatMap(({ id, name, entry, right }) =>
        right === 'none' && entry !== 'none' ? [{ id, name, right: entry }] : [],
      ),
      staying: after.flatMap(({ id, name, right }) =>
        right === 'none' ? [] : [{ id, name, right }],
      ),
    };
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

async function guestsOf(database: Database, { organization }: Session): Promise<Id[]> {
  const guests = await database
    .selectFrom('account')
    .select('id')
    .where('organization_id', '=', organization)
    .where('role', '=', 'guest')
    .execute();
  return guests.map(({ id }) => id);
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
