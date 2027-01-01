import { Injectable } from '@nestjs/common';
import { idSchema, limits, type Id, type Role } from '@zukumi/model';
import {
  isProvidedChange,
  type AccountRow,
  type Belongings,
  type Handover,
  type OrderedDeletion,
  type Page,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { z } from 'zod';
import { raiseAccessVersions } from '../access/access-versions.ts';
import { requireAllowedDomain } from '../access/allowed-domains.ts';
import { forgetUnusedNotices } from '../access/unused-notice.ts';
import { AuditLog } from '../audit/audit-log.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import type { OidcSettings } from '../identity/oidc-client.ts';
import type { Session } from '../identity/sessions.ts';
import { countLinksOnOtherBoards, revokeLinksOnOtherBoards } from '../sharing/links-of-account.ts';
import { CLOCK, DATABASE, OIDC } from '../tokens.ts';
import { AdministrativeChange } from './administrative-change.ts';
import { isAdministrator } from '../identity/roles.ts';
import { needsOf } from '../needs.ts';
import {
  personalBoards,
  countBoardsUsedByOthers,
  teamsOwnedAlone,
  byName,
} from './account-belongings.ts';
import {
  type ManagedAccount,
  noteChangedAccount,
  makeGuestInTeams,
  requireAnotherOwner,
  requireOwner,
  refuseOwnAccount,
  stateOf,
} from './account-rules.ts';

/** How long a deletion can be taken back. */
const deletionDelayMs = 24 * 60 * 60 * 1000;

const positionSchema = z.object({ name: z.string().regex(/^\P{Cc}*$/u), id: idSchema });

interface ManagedAccountsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly bus: Bus;
  readonly changes: AdministrativeChange;
  readonly audit: AuditLog;
  readonly provider: OidcSettings | null;
}

export const managedAccountsNeeds = needsOf<ManagedAccountsNeeds>('ManagedAccounts', {
  database: DATABASE,
  clock: CLOCK,
  bus: Bus,
  changes: AdministrativeChange,
  audit: AuditLog,
  provider: OIDC,
});

/** What the administration does with accounts. Only owners decide about owners. */
@Injectable()
export class ManagedAccounts {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly bus: Bus;
  private readonly changes: AdministrativeChange;
  private readonly audit: AuditLog;
  private readonly hasProvidedAdmins: boolean;
  private readonly comesFromProvider: boolean;

  constructor(
    @managedAccountsNeeds.injected
    { database, clock, bus, changes, audit, provider }: ManagedAccountsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.bus = bus;
    this.changes = changes;
    this.audit = audit;
    this.comesFromProvider = provider !== null;
    this.hasProvidedAdmins = provider !== null && provider.adminGroup !== null;
  }

  async list(organization: Id, cursor: string | undefined): Promise<Page<AccountRow>> {
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.database
      .selectFrom('account')
      .select([
        'id',
        'display_name as name',
        'color',
        shownPicture('account.id').as('picture'),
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
      ({ id, name, color, picture, email, role, blockedAt, deletionAt }) => ({
        person: accountRef({ id, name, color, picture }),
        email,
        role,
        state: stateOf({ blockedAt, deletionAt }),
        deletionAt: deletionAt?.toISOString() ?? null,
        isBlockedForLong:
          blockedAt !== null &&
          deletionAt === null &&
          blockedAt <= monthsBefore(this.clock.now(), 12),
        hasProvidedAdmins: this.hasProvidedAdmins,
        comesFromProvider: this.comesFromProvider,
      }),
      ({ name, id }) => ({ name, id }),
    );
  }

  async changeRole(session: Session, account: Id, role: Role): Promise<void> {
    await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      if (target.role === role) return;
      requireOwner(actorRole, target.role, role);
      if (this.hasProvidedAdmins && isProvidedChange(target.role, role)) {
        throw new ProblemException('forbidden');
      }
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
    const deletionAt = await this.changes.run(session, async (transaction, actorRole) => {
      const target = await this.find(transaction, session, account);
      requireOwner(actorRole, target.role);
      if (target.deletionAt !== null) return target.deletionAt;
      const teams = await teamsOwnedAlone(transaction, account);
      if (teams.length > 0) throw new ProblemException('last_owner');
      const now = this.clock.now();
      const due = new Date(now.getTime() + deletionDelayMs);
      await this.shutOut(transaction, account, {
        blocked_at: target.blockedAt ?? now,
        deletion_at: due,
      });
      // Only now are the boards locked, so that nobody can share one unnoticed.
      if ((await countBoardsUsedByOthers(transaction, account, now)) !== boardsUsedByOthers) {
        throw new ProblemException('belongings_changed');
      }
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
    const before = await transaction
      .selectFrom('team_member')
      .select('role')
      .where('team_id', '=', team)
      .where('account_id', '=', to)
      .executeTakeFirst();
    if (before?.role === 'guest') await requireAllowedDomain(transaction, to);
    if (before === undefined || !owned.people.some(({ id }) => id === to)) {
      throw new ProblemException('invalid_request');
    }
    await transaction
      .updateTable('team_member')
      .set({ role: 'owner' })
      .where('team_id', '=', team)
      .where('account_id', '=', to)
      .execute();
    await raiseAccessVersions(transaction, (board) => board('team_id', '=', team));
    await forgetUnusedNotices(transaction, team);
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
        // The new owner has not been told yet that nobody uses the board.
        unused_notice_at: null,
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

function monthsBefore(moment: Date, months: number): Date {
  const before = new Date(moment);
  before.setUTCMonth(before.getUTCMonth() - months);
  return before;
}
