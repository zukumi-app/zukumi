import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { can, type Id } from '@zukumi/model';
import type { AccessAnswer, AccessRequests as OpenRequests } from '@zukumi/model/service';
import { sql } from 'kysely';
import { AccessEntries } from '../access/access-entries.ts';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { ProblemException } from '../http/problem.ts';
import { accountRef, shownPicture } from '../identity/people.ts';
import { describeError } from '../log.ts';
import { Notifications } from '../notifications/notifications.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { needsOf } from '../needs.ts';

const hourMs = 60 * 60 * 1000;
const requestsPerHour = 20;

interface AccessRequestsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly entries: AccessEntries;
  readonly notifications: Notifications;
}
export const accessRequestsNeeds = needsOf<AccessRequestsNeeds>('AccessRequests', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  entries: AccessEntries,
  notifications: Notifications,
});

/** Asking for access to a board one cannot see. */
@Injectable()
export class AccessRequests {
  private readonly logger = new Logger(AccessRequests.name);

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly entries: AccessEntries;
  private readonly notifications: Notifications;

  constructor(
    @accessRequestsNeeds.injected
    { database, clock, access, entries, notifications }: AccessRequestsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.entries = entries;
    this.notifications = notifications;
  }

  /**
   * Does the same whether or not there is such a board, so that nobody can find out. That is why it does
   * not wait until those who decide have been told.
   */
  async ask(person: Id, askedFor: Id): Promise<void> {
    const isNew = await this.database
      .transaction()
      .execute((transaction) => this.add(transaction, person, askedFor));
    if (!isNew) return;
    this.tellDeciders(person, askedFor).catch((error: unknown) => {
      // The request stays in the list of the board.
      this.logger.warn('nobody told about a request', describeError(error));
    });
  }

  /** One request of a person after the other, or some of them would not be counted. */
  private async add(transaction: Database, person: Id, askedFor: Id): Promise<boolean> {
    await sql`
      select pg_advisory_xact_lock(hashtextextended(${`access-requests/${person}`}, 0))
    `.execute(transaction);
    const now = this.clock.now();
    const { recent } = await transaction
      .selectFrom('access_request')
      .select(({ fn }) => fn.countAll<number>().as('recent'))
      .where('account_id', '=', person)
      .where('asked_at', '>', new Date(now.getTime() - hourMs))
      .executeTakeFirstOrThrow();
    if (recent >= requestsPerHour) throw new ProblemException('rate_limited');
    const id = randomUUID();
    const { numInsertedOrUpdatedRows: added } = await transaction
      .insertInto('access_request')
      .values((query) => ({
        id,
        account_id: person,
        asked_for: askedFor,
        day: sql<Date>`(${now}::timestamptz at time zone 'UTC')::date`,
        board_id: query
          .selectFrom('board')
          .select('board.id')
          .where('board.id', '=', askedFor)
          .where('board.trashed_at', 'is', null),
        asked_at: now,
      }))
      .onConflict((conflict) => conflict.columns(['account_id', 'asked_for', 'day']).doNothing())
      .executeTakeFirstOrThrow();
    return added !== 0n;
  }

  /** Tells the first of these groups in which somebody can decide. */
  private async tellDeciders(person: Id, board: Id): Promise<void> {
    const rights = await this.access.rightsOf(board, [person]);
    if (rights.get(person)?.right !== 'none') return;
    await this.database.transaction().execute(async (transaction) => {
      let deciders: readonly { readonly account: Id }[] = [];
      for (const find of [invitedWithFullAccess, ownersOf, administratorsOfTeam, membersOf]) {
        deciders = await this.entitledAmong(transaction, board, await find(transaction, board));
        if (deciders.length > 0) break;
      }
      if (deciders.length === 0) deciders = await administrationFor(transaction, board);
      await this.notifications.add(
        transaction,
        deciders
          .filter(({ account }) => account !== person)
          .map(({ account }) => ({
            person: account,
            kind: 'access_requested',
            board,
            actor: person,
          })),
      );
    });
  }

  /** An entry or a role can say more than the person may do, for example after becoming a guest. */
  private async entitledAmong(
    transaction: Database,
    board: Id,
    people: readonly { readonly account: Id }[],
  ): Promise<{ readonly account: Id }[]> {
    const rights = await this.access.rightsOf(
      board,
      people.map(({ account }) => account),
      transaction,
    );
    return people.filter(({ account }) =>
      can(rights.get(account)?.right ?? 'none', 'manage_access'),
    );
  }

  /** Open requests of people who still have no access. */
  async list(board: Id, reader: Id): Promise<OpenRequests> {
    const rows = await this.database
      .selectFrom('access_request as request')
      .innerJoin('account', 'account.id', 'request.account_id')
      .select([
        'request.id',
        'request.asked_at as at',
        'account.id as account',
        'account.display_name as name',
        'account.color',
        shownPicture('account.id').as('picture'),
      ])
      .where('request.board_id', '=', board)
      .where('request.answered_at', 'is', null)
      .orderBy('request.asked_at')
      .execute();
    const rights = await this.access.rightsOf(
      board,
      rows.map(({ account }) => account),
    );
    // Last, so that nothing is newer than the right to see it.
    await this.access.require(board, reader, 'manage_access');
    return {
      requests: rows
        .filter(({ account }) => rights.get(account)?.right === 'none')
        .map(({ id, at, account, name, color, picture }) => ({
          id,
          person: accountRef({ id: account, name, color, picture }),
          at: at.toISOString(),
        })),
    };
  }

  /** The person learns nothing if the request is declined. */
  async answer(request: Id, actor: Id, { right }: AccessAnswer): Promise<void> {
    const found = await this.database
      .selectFrom('access_request')
      .select(['board_id as board', 'account_id as account'])
      .where('id', '=', request)
      .where('answered_at', 'is', null)
      .executeTakeFirst();
    const { board, account } = found ?? { board: null, account: null };
    if (board === null) throw new ProblemException('not_found');
    if (right === null) {
      await this.access.change(board, actor, 'manage_access', (transaction) =>
        this.close(transaction, { request, board, account }),
      );
      return;
    }
    const isOpen = await this.access.changeAccess(
      board,
      actor,
      'manage_access',
      async (transaction) => {
        await this.close(transaction, { request, board, account });
        // Somebody has let the person in another way meanwhile, which counts.
        if ((await this.access.rightFor(board, account, transaction)) !== 'none') return false;
        await this.entries.write(transaction, { board, actor, account, right });
        await this.notifications.add(transaction, [
          { person: account, kind: 'access_answered', board, actor },
        ]);
        return true;
      },
    );
    if (!isOpen) throw new ProblemException('not_found');
  }

  /**
   * Also closes what the person has asked on other days. Only one answer counts, even if several people
   * give theirs at the same moment.
   */
  private async close(
    transaction: Database,
    { request, board, account }: Record<'request' | 'board' | 'account', Id>,
  ): Promise<void> {
    const closed = await transaction
      .updateTable('access_request')
      .set({ answered_at: this.clock.now() })
      .where('board_id', '=', board)
      .where('account_id', '=', account)
      .where('answered_at', 'is', null)
      .returning('id')
      .execute();
    if (!closed.some(({ id }) => id === request)) throw new ProblemException('not_found');
  }
}

function invitedWithFullAccess(database: Database, board: Id): Promise<{ account: Id }[]> {
  return database
    .selectFrom('board_access')
    .innerJoin('board', 'board.id', 'board_access.board_id')
    .select('board_access.account_id as account')
    .where('board.id', '=', board)
    .where('board.trashed_at', 'is', null)
    .where('board_access.access_right', '=', 'full')
    .execute();
}

/** Of a personal board the owner, of a board of a team the owners of the team. */
async function ownersOf(database: Database, board: Id): Promise<{ account: Id }[]> {
  const owners = await database
    .selectFrom('board')
    .leftJoin('team_member as member', (join) =>
      join.onRef('member.team_id', '=', 'board.team_id').on('member.role', '=', 'owner'),
    )
    .select((select) => select.fn.coalesce('board.owner_id', 'member.account_id').as('account'))
    .where('board.id', '=', board)
    .where('board.trashed_at', 'is', null)
    .execute();
  return owners.flatMap(({ account }) => (account === null ? [] : [{ account }]));
}

function administratorsOfTeam(database: Database, board: Id): Promise<{ account: Id }[]> {
  return database
    .selectFrom('board')
    .innerJoin('team_member as member', 'member.team_id', 'board.team_id')
    .select('member.account_id as account')
    .where('member.role', '=', 'admin')
    .where('board.id', '=', board)
    .where('board.trashed_at', 'is', null)
    .execute();
}

/**
 * Of the team, the project or the board. What they may do comes from the default of the board, the
 * project or their role in the organization.
 */
function membersOf(database: Database, board: Id): Promise<{ account: Id }[]> {
  return database
    .selectFrom('board')
    .innerJoin('team_member as member', 'member.team_id', 'board.team_id')
    .select('member.account_id as account')
    .where('board.id', '=', board)
    .where('board.trashed_at', 'is', null)
    .union(
      database
        .selectFrom('board')
        .innerJoin('project_access as entry', 'entry.project_id', 'board.project_id')
        .select('entry.account_id as account')
        .where('board.id', '=', board)
        .where('board.trashed_at', 'is', null),
    )
    .union(
      database
        .selectFrom('board')
        .innerJoin('board_access as entry', 'entry.board_id', 'board.id')
        .select('entry.account_id as account')
        .where('board.id', '=', board)
        .where('board.trashed_at', 'is', null),
    )
    .execute();
}

/**
 * They cannot answer the request, but give the team an owner who can. Nobody but the owner may know
 * about a personal board, not even they.
 */
function administrationFor(database: Database, board: Id): Promise<{ account: Id }[]> {
  return database
    .selectFrom('board')
    .innerJoin('account', 'account.organization_id', 'board.organization_id')
    .select('account.id as account')
    .where('board.id', '=', board)
    .where('board.team_id', 'is not', null)
    .where('board.trashed_at', 'is', null)
    .where('account.role', 'in', ['owner', 'admin'])
    .where('account.blocked_at', 'is', null)
    .execute();
}
