import { Inject, Injectable } from '@nestjs/common';
import {
  accountDeletion,
  idSchema,
  limits,
  type AccountRow,
  type Belongings,
  type Handover,
  type Id,
  type OrderedDeletion,
  type Page,
  type Role,
} from '@zukumi/model';
import { sql } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { z } from 'zod';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { requireAllowedDomain } from '../access/allowed-domains.ts';
import { AuditLog } from '../audit/audit-log.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { inNameOrder } from '../database/name-order.ts';
import { recordEvent } from '../events/record-event.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { countLinksOnOtherBoards, revokeLinksOnOtherBoards } from '../sharing/links-of-account.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { AdministrativeChange } from './administrative-change.ts';
import { isAdministrator } from '../identity/roles.ts';

/** How long a deletion can be taken back. */
const deletionDelayMs = 24 * 60 * 60 * 1000;

const positionSchema = z.object({ name: z.string().regex(/^\P{Cc}*$/u), id: idSchema });

/** Same order for every language, so that the pages of a list fit together. */
const byName = inNameOrder('account.display_name');

interface ManagedAccount {
  readonly role: Role;
  readonly blockedAt: Date | null;
  readonly deletionAt: Date | null;
}

/** What the administration does with accounts. Only owners decide about owners. */
@Injectable()
export class ManagedAccounts {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(Bus) private readonly bus: Bus,
    @Inject(AdministrativeChange) private readonly changes: AdministrativeChange,
    @Inject(AuditLog) private readonly audit: AuditLog,
  ) {}

  async list(organization: Id, cursor: string | undefined): Promise<Page<AccountRow>> {
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.database
      .selectFrom('account')
      .select([
        'id',
        'display_name as name',
        'color',
        'email',
        'role',
        'blocked_at as blockedAt',
        'deletion_at as deletionAt',
      ])
      .where('organization_id', '=', organization)
      .$if(after !== null, (query) =>
        query.where(sql<boolean>`(${byName}, account.id) > (${after?.name}, ${after?.id}::uuid)`),
      )
      .orderBy(byName)
      .orderBy('id')
      .limit(limits.itemsPerPage + 1)
      .execute();
    return toPage(
      rows,
      limits.itemsPerPage,
      ({ id, name, color, email, role, blockedAt, deletionAt }) => ({
        person: accountRef({ id, name, color }),
        email,
        role,
        state: stateOf({ blockedAt, deletionAt }),
        deletionAt: deletionAt?.toISOString() ?? null,
        isBlockedForLong:
          blockedAt !== null &&
          deletionAt === null &&
          blockedAt <= monthsBefore(this.clock.now(), 12),
      }),
      ({ name, id }) => ({ name, id }),
    );
  }

  async changeRole(session: Session, account: Id, role: Role): Promise<void> {
    await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      if (target.role === role) return;
      requireOwner(actorRole, target.role, role);
      if (target.role === 'owner') await requireAnotherOwner(transaction, session, account);
      if (target.role === 'guest') await requireAllowedDomain(transaction, account);
      await transaction.updateTable('account').set({ role }).where('id', '=', account).execute();
      if (role === 'guest') await makeGuestInTeams(transaction, account);
      await noteChangedAccount(transaction, account, {
        isAdministrationAffected: isAdministrator(target.role) || isAdministrator(role),
      });
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'account.role_changed',
        target: { type: 'account', id: account },
        before: target.role,
        after: role,
      });
    });
  }

  /** Ends all sessions and with them all open boards. */
  async block(session: Session, account: Id): Promise<void> {
    refuseOwnAccount(session, account);
    await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.blockedAt !== null) return;
      await this.shutOut(transaction, account, { blocked_at: this.clock.now() });
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'account.blocked',
        target: { type: 'account', id: account },
      });
    });
    this.bus.tellSessions({ account });
  }

  async unblock(session: Session, account: Id): Promise<void> {
    await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.deletionAt !== null) throw new ProblemException('invalid_request');
      if (target.blockedAt === null) return;
      await transaction
        .updateTable('account')
        .set({ blocked_at: null })
        .where('id', '=', account)
        .execute();
      await noteChangedAccount(transaction, account);
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'account.unblocked',
        target: { type: 'account', id: account },
      });
    });
  }

  /**
   * Blocks the account at once. The keeper deletes it when the time has come. Names how many boards
   * others lose, so that nobody deletes one that was shared a moment ago.
   */
  async orderDeletion(
    session: Session,
    account: Id,
    boardsUsedByOthers: number,
  ): Promise<OrderedDeletion> {
    refuseOwnAccount(session, account);
    if (!accountDeletion.isOffered) throw new ProblemException('forbidden');
    const deletionAt = await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.deletionAt !== null) return target.deletionAt;
      const teams = await teamsOwnedAlone(transaction, account);
      if (teams.length > 0) throw new ProblemException('last_owner');
      const now = this.clock.now();
      if ((await countBoardsUsedByOthers(transaction, account, now)) !== boardsUsedByOthers) {
        throw new ProblemException('belongings_changed');
      }
      const due = new Date(now.getTime() + deletionDelayMs);
      await this.shutOut(transaction, account, {
        blocked_at: target.blockedAt ?? now,
        deletion_at: due,
      });
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'account.deletion_ordered',
        target: { type: 'account', id: account },
      });
      return due;
    });
    this.bus.tellSessions({ account });
    return { deletionAt: deletionAt.toISOString() };
  }

  /** The account stays blocked, because it may have been before. */
  async cancelDeletion(session: Session, account: Id): Promise<void> {
    await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.deletionAt === null) return;
      // As long as the account is there, it is not too late. The lock decides who comes first.
      await transaction
        .updateTable('account')
        .set({ deletion_at: null })
        .where('id', '=', account)
        .execute();
      await this.audit.record(transaction, {
        actor: session.person.id,
        action: 'account.deletion_cancelled',
        target: { type: 'account', id: account },
      });
    });
  }

  /** Says how many personal boards there are and who could take them over, but not their names. */
  async belongings(session: Session, account: Id): Promise<Belongings> {
    await this.find(this.database, session, account);
    const boards = await personalBoards(this.database, account);
    return {
      teams: await teamsOwnedAlone(this.database, account),
      personalBoards: boards.length,
      sharedBoards: boards.filter(({ people }) => people.length > 0),
      boardsUsedByOthers: await countBoardsUsedByOthers(this.database, account, this.clock.now()),
      linksOnOtherBoards: await countLinksOnOtherBoards(this.database, account, this.clock.now()),
    };
  }

  /** Only for blocked accounts, like the handover of boards. */
  async revokeLinks(session: Session, account: Id): Promise<void> {
    const boards = await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.blockedAt === null) throw new ProblemException('invalid_request');
      return revokeLinksOnOtherBoards(transaction, this.audit, {
        account,
        actor: session.person.id,
        now: this.clock.now(),
      });
    });
    for (const board of boards) this.bus.tellBoard(board, { type: 'access' });
  }

  /** Only for blocked accounts, otherwise the administration could take boards from anybody. */
  async handOver(session: Session, account: Id, handover: Handover): Promise<void> {
    await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.blockedAt === null) throw new ProblemException('invalid_request');
      if ('team' in handover) await this.handOverTeam(transaction, session, account, handover);
      else await this.handOverBoard(transaction, session, account, handover);
    });
  }

  private async handOverTeam(
    transaction: DatabaseTransaction,
    session: Session,
    account: Id,
    { team, to }: Extract<Handover, { team: Id }>,
  ): Promise<void> {
    await transaction
      .selectFrom('team')
      .select('id')
      .where('id', '=', team)
      .forNoKeyUpdate()
      .execute();
    const teams = await teamsOwnedAlone(transaction, account);
    const owned = teams.find((candidate) => candidate.team.id === team);
    if (owned === undefined) throw new ProblemException('not_found');
    if (!owned.people.some(({ id }) => id === to)) throw new ProblemException('invalid_request');
    const before = await transaction
      .selectFrom('team_member')
      .select('role')
      .where('team_id', '=', team)
      .where('account_id', '=', to)
      .executeTakeFirstOrThrow();
    await transaction
      .updateTable('team_member')
      .set({ role: 'owner' })
      .where('team_id', '=', team)
      .where('account_id', '=', to)
      .execute();
    await raiseAccessVersions(transaction, (board) => board('team_id', '=', team));
    await this.audit.record(transaction, {
      actor: session.person.id,
      action: 'team.member_changed',
      target: { type: 'team', id: team },
      before: { person: to, value: before.role },
      after: { person: to, value: 'owner' },
    });
  }

  private async handOverBoard(
    transaction: DatabaseTransaction,
    session: Session,
    account: Id,
    { board, to }: Extract<Handover, { board: Id }>,
  ): Promise<void> {
    await transaction
      .selectFrom('board')
      .select('id')
      .where('id', '=', board)
      .forNoKeyUpdate()
      .execute();
    const boards = await personalBoards(transaction, account);
    const owned = boards.find((candidate) => candidate.board === board);
    if (owned === undefined) throw new ProblemException('not_found');
    if (!owned.people.some(({ id }) => id === to)) throw new ProblemException('invalid_request');
    // The owner needs no entry.
    await transaction
      .deleteFrom('board_access')
      .where('board_id', '=', board)
      .where('account_id', '=', to)
      .execute();
    await transaction
      .updateTable('board')
      .set((builder) => ({
        owner_id: to,
        access_version: builder('access_version', '+', 1),
        version: builder('version', '+', 1),
      }))
      .where('id', '=', board)
      .execute();
    await this.audit.record(transaction, {
      actor: session.person.id,
      action: 'board.owner_changed',
      target: { type: 'board', id: board },
      before: { type: 'account', id: account },
      after: { type: 'account', id: to },
    });
    const origin = { by: session.person.id, at: this.clock.now(), subject: to };
    await recordEvent(transaction, board, { kind: 'access_changed', right: 'full' }, origin);
  }

  /** Locks the account, because the keeper may be deleting it at this moment. */
  private async find(
    database: Database,
    { organization }: Session,
    account: Id,
  ): Promise<ManagedAccount> {
    const found = await database
      .selectFrom('account')
      .select(['role', 'blocked_at as blockedAt', 'deletion_at as deletionAt'])
      .where('id', '=', account)
      .where('organization_id', '=', organization)
      .forNoKeyUpdate()
      .executeTakeFirst();
    if (found === undefined) throw new ProblemException('not_found');
    return found;
  }

  private async shutOut(
    transaction: DatabaseTransaction,
    account: Id,
    state: { blocked_at: Date; deletion_at?: Date },
  ): Promise<void> {
    await transaction.updateTable('account').set(state).where('id', '=', account).execute();
    await transaction.deleteFrom('session').where('account_id', '=', account).execute();
    await noteChangedAccount(transaction, account);
  }
}

/** Boards of an account, each with everybody who could take it over. */
async function personalBoards(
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
          .select(['account.id', 'account.display_name as name', 'account.color'])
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
async function countBoardsUsedByOthers(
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
            .where('expires_at', '>', now),
        ),
      ]),
    )
    .executeTakeFirstOrThrow();
  return count;
}

/** Role and state of an account count for every board it belongs to. */
async function noteChangedAccount(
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

/** Teams that would be left without an owner. */
async function teamsOwnedAlone(database: Database, account: Id): Promise<Belongings['teams']> {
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
          .select(['account.id', 'account.display_name as name', 'account.color'])
          .whereRef('member.team_id', '=', 'team.id')
          .where('member.account_id', '<>', account)
          .where('account.blocked_at', 'is', null)
          .where('account.role', '<>', 'guest')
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

/**
 * Guests of the organization are guests in every team, but no team may lose its last owner. Locks the
 * memberships and not the teams, because whoever changes a team holds its lock and waits for the account.
 */
async function makeGuestInTeams(transaction: DatabaseTransaction, account: Id): Promise<void> {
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

async function requireAnotherOwner(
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
function requireOwner(actor: Role, ...affected: readonly Role[]): void {
  if (actor !== 'owner' && affected.includes('owner')) throw new ProblemException('forbidden');
}

/** Otherwise somebody could lock the last owner out by mistake. */
function refuseOwnAccount({ person }: Session, account: Id): void {
  if (person.id === account) throw new ProblemException('invalid_request');
}

function stateOf({
  blockedAt,
  deletionAt,
}: Pick<ManagedAccount, 'blockedAt' | 'deletionAt'>): AccountRow['state'] {
  if (deletionAt !== null) return 'deleting';
  return blockedAt === null ? 'active' : 'blocked';
}

function monthsBefore(moment: Date, months: number): Date {
  const before = new Date(moment);
  before.setUTCMonth(before.getUTCMonth() - months);
  return before;
}
