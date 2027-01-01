import { Injectable } from '@nestjs/common';
import { isGuest, limits, type ExportRight, type Id } from '@zukumi/model';
import type {
  BoardCreate,
  BoardDates,
  BoardDetails,
  BoardFilter,
  BoardOrder,
  BoardPatch,
  BoardSummary,
  BoardVisit,
  FoundBoard,
  Page,
} from '@zukumi/model/service';
import { sql, type RawBuilder, type SqlBool, type Updateable } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import type { CurrentRight } from '../access/current-right.ts';
import { isNotBlocked } from '../access/not-blocked.ts';
import { othersWithAccess } from '../access/others-with-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import { Bus } from '../bus/bus.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Clock } from '../clock.ts';
import type { Database, DatabaseTransaction, Tables } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import { forgetMarks } from '../object-info/record-marks.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { boardsWith, setName, type WantedText } from '../search/board-texts.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { noteUse } from './board-use.ts';
import { createdBoard, insertBoard } from './new-board.ts';
import { known, placesOf } from './places.ts';
import { needsOf } from '../needs.ts';
import {
  namePositionSchema,
  visitPositionSchema,
  byName,
  isBehindName,
  isBehindVisit,
} from './board-order.ts';

export interface WantedBoards {
  readonly team?: Id | undefined;
  readonly project?: Id | undefined;
  readonly show?: BoardFilter | undefined;
  /** By last visit if nothing is said. */
  readonly sort?: BoardOrder | undefined;
  /** Without who is on the boards. */
  readonly people?: 'none' | undefined;
  /** Boards that contain a text, without case and accents. */
  readonly contains?: WantedText | undefined;
}

/** 90 days after the notice. Whoever opens the board keeps it, even before the notice is taken back. */
const discardTime = sql<Date | null>`
  case when board.last_used_month < date_trunc('month', board.unused_notice_at at time zone 'UTC')
    then board.unused_notice_at + interval '90 days'
  end
`;

function isShown(filter: BoardFilter, reader: Id): RawBuilder<SqlBool> {
  switch (filter) {
    case 'all':
      return sql`true`;
    case 'favorites':
      return sql`favorite.board_id is not null`;
    case 'own':
      return sql`board.owner_id = ${reader}`;
    case 'shared':
      return sql`board.owner_id <> ${reader}`;
  }
}

/** Columns for what is part of the change. */
function columnsFor(patch: BoardPatch): Updateable<Tables['board']> {
  const { name, language, authorDisplay, exportRight } = patch;
  const { allowsAssigning, recordsChanges, startView } = patch;
  return {
    ...(name !== undefined && { name }),
    ...(language !== undefined && { language }),
    ...(authorDisplay !== undefined && { author_display: authorDisplay }),
    ...(exportRight !== undefined && { export_right: exportRight }),
    ...(allowsAssigning !== undefined && { allows_assigning: allowsAssigning }),
    ...(recordsChanges !== undefined && { records_changes: recordsChanges }),
    ...(startView !== undefined && {
      start_view: startView === null ? null : JSON.stringify(startView),
    }),
  };
}

interface Changed {
  readonly board: Id;
  readonly account: Id;
  readonly before: { readonly name: string; readonly exportRight: ExportRight };
}

interface BoardsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly bus: Bus;
  readonly presentPeople: PresentPeople;
  readonly auditLog: AuditLog;
}

export const boardsNeeds = needsOf<BoardsNeeds>('Boards', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  bus: Bus,
  presentPeople: PresentPeople,
  auditLog: AuditLog,
});

@Injectable()
export class Boards {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly bus: Bus;
  private readonly presentPeople: PresentPeople;
  private readonly auditLog: AuditLog;

  constructor(
    @boardsNeeds.injected
    { database, clock, access, bus, presentPeople, auditLog }: BoardsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.bus = bus;
    this.presentPeople = presentPeople;
    this.auditLog = auditLog;
  }

  /**
   * By name, or last visited first with those without a visit at the end. A position belongs to one
   * order, so the other one refuses it.
   */
  async list(
    account: Id,
    wanted: WantedBoards,
    cursor: string | undefined,
  ): Promise<Page<BoardSummary>> {
    const rows = await this.rowsFor(account, wanted, cursor);
    const ids = rows.map(({ id }) => id);
    const [present, places] = await Promise.all([
      this.presentPeople.on(wanted.people === 'none' ? [] : ids),
      placesOf(this.database, ids, account),
    ]);
    // Afterwards, so that nothing about a board is newer than the right to see it.
    const rights = await this.access.rightsOn(ids, account);
    const { items, next } = toPage(
      rows,
      limits.itemsPerPage,
      ({ id, name, exportRight, favorite, visitedAt, discardAt, isUntouched, sharedWith }) => ({
        id,
        name,
        place: known(places, id),
        right: rights.get(id)?.right ?? 'none',
        isVisit: rights.get(id)?.isVisit ?? false,
        exportRight,
        isFavorite: favorite !== null,
        visitedAt: visitedAt?.toISOString() ?? null,
        ...(discardAt !== null && { discardAt: discardAt.toISOString() }),
        ...(sharedWith !== null && { sharedWith }),
        isUntouched,
        present: present.get(id) ?? [],
      }),
      ({ id, name, visitedAt }) => (wanted.sort === 'name' ? { id, name } : { id, visitedAt }),
    );
    return { items: items.filter(({ right }) => right !== 'none'), next };
  }

  private async rowsFor(
    account: Id,
    { team, project, show = 'all', sort = 'visited', contains }: WantedBoards,
    cursor: string | undefined,
  ) {
    const isByName = sort === 'name';
    const isNext = isByName
      ? isBehindName(decodeCursor(namePositionSchema, cursor))
      : isBehindVisit(decodeCursor(visitPositionSchema, cursor));
    return this.shownTo(account)
      .where(isShown(show, account))
      .$if(team !== undefined, (query) => query.where('board.team_id', '=', team ?? null))
      .$if(project !== undefined, (query) => query.where('board.project_id', '=', project ?? null))
      .$if(contains !== undefined, (query) =>
        query.where(
          'board.id',
          'in',
          boardsWith(this.database, contains ?? { folded: '', isNameOnly: true }),
        ),
      )
      .where(isNext)
      .$if(isByName, (query) => query.orderBy(byName))
      .$if(!isByName, (query) =>
        query.orderBy('visit.visited_at', (order) => order.desc().nullsLast()),
      )
      .orderBy('board.id')
      .limit(limits.itemsPerPage + 1)
      .execute();
  }

  private shownTo(account: Id) {
    return this.database
      .selectFrom('board')
      .leftJoin('board_visit as visit', (join) =>
        join.onRef('visit.board_id', '=', 'board.id').on('visit.account_id', '=', account),
      )
      .leftJoin('favorite', (join) =>
        join.onRef('favorite.board_id', '=', 'board.id').on('favorite.account_id', '=', account),
      )
      .select([
        'board.id',
        'board.name',
        'board.export_right as exportRight',
        'favorite.board_id as favorite',
        'visit.visited_at as visitedAt',
        discardTime.as('discardAt'),
        sql<boolean>`board.seq = 0`.as('isUntouched'),
        othersWithAccess(account, this.clock.now()).as('sharedWith'),
      ])
      .where((builder) => this.access.isReadable(builder, account))
      .where(isNotBlocked(account));
  }

  async create(session: Session, key: Id, board: BoardCreate): Promise<BoardDetails> {
    const { person } = session;
    const id =
      (await this.database
        .transaction()
        .execute((transaction) => insertBoard(transaction, session, { key, board }))) ??
      (await createdBoard(this.database, person.id, key));
    if (id === null) throw new ProblemException('not_found');
    return this.details(id, person.id);
  }

  /** The administration sees name and place of a board before it gives a reason. */
  async find(board: Id, account: Id): Promise<FoundBoard> {
    const current = await this.currentRight(board, account);
    if (!current.needsReason) return this.describe(board, account, current);
    const { name } = await this.database
      .selectFrom('board')
      .select('name')
      .where('id', '=', board)
      .executeTakeFirstOrThrow();
    const place = known(await placesOf(this.database, [board], account), board);
    return { id: board, name, place, right: 'none', needsReason: true };
  }

  async details(board: Id, account: Id): Promise<BoardDetails> {
    const current = await this.currentRight(board, account);
    if (current.needsReason) throw new ProblemException('reason_needed');
    return this.describe(board, account, current);
  }

  /** Guests work on single boards. The past of a board is nothing they need for that. */
  async dates(board: Id, { person, role }: Session): Promise<BoardDates> {
    await this.access.require(board, person.id, 'view');
    if (isGuest(role)) throw new ProblemException('forbidden');
    const now = this.clock.now();
    // Entries are deleted after some days. By then the snapshot has the last of them.
    const changedAt = sql`
      coalesce(
        (select entry.created_at from board_entry as entry
          where entry.board_id = board.id
            and (entry.shown_at is null or entry.shown_at <= ${now}::timestamptz)
          order by entry.seq desc limit 1),
        (select snapshot.created_at from board_snapshot as snapshot
          where snapshot.board_id = board.id and snapshot.seq > 0)
      )
    `;
    return this.database
      .selectFrom('board')
      .select([
        sql<string | null>`to_char(board.created_on, 'YYYY-MM-DD')`.as('createdOn'),
        sql<string | null>`to_char(${changedAt} at time zone 'UTC', 'YYYY-MM-DD')`.as('changedOn'),
      ])
      .where('board.id', '=', board)
      .executeTakeFirstOrThrow(() => new ProblemException('not_found'));
  }

  private async currentRight(board: Id, account: Id): Promise<CurrentRight> {
    const current = (await this.access.rightsOf(board, [account])).get(account);
    if (current === undefined || (current.right === 'none' && !current.needsReason)) {
      throw new ProblemException('not_found');
    }
    return current;
  }

  private async describe(
    board: Id,
    account: Id,
    { right, isVisit }: CurrentRight,
  ): Promise<BoardDetails> {
    const row = await this.database
      .selectFrom('board')
      .leftJoin('board_visit as visit', (join) =>
        join.onRef('visit.board_id', '=', 'board.id').on('visit.account_id', '=', account),
      )
      .leftJoin('favorite', (join) =>
        join.onRef('favorite.board_id', '=', 'board.id').on('favorite.account_id', '=', account),
      )
      .leftJoin('guest', (join) => join.on('guest.id', '=', account))
      .select([
        'board.id',
        'board.name',
        'board.language',
        'board.author_display as authorDisplay',
        'board.export_right as exportRight',
        'board.allows_assigning as allowsAssigning',
        'board.records_changes as recordsChanges',
        'board.version',
        'board.start_view as startView',
        'favorite.board_id as favorite',
        'visit.view as visitView',
        'guest.view as guestView',
      ])
      .where('board.id', '=', board)
      .executeTakeFirst();
    if (row === undefined) throw new ProblemException('not_found');
    const { visitView, guestView, favorite, ...details } = row;
    const place = known(await placesOf(this.database, [board], account), board);
    return {
      ...details,
      ...{ place, right, isVisit },
      isFavorite: favorite !== null,
      needsReason: false,
      view: visitView ?? guestView,
    };
  }

  async change(
    board: Id,
    account: Id,
    knownVersion: number,
    patch: BoardPatch,
  ): Promise<BoardDetails> {
    const isOnlyName = Object.keys(patch).every((setting) => setting === 'name');
    const action = isOnlyName ? 'change_board' : 'change_settings';
    const changed = await this.access.change(board, account, action, async (transaction) => {
      await this.access.requireLasting(board, account, action, transaction);
      const before = await transaction
        .selectFrom('board')
        .select(['name', 'export_right as exportRight'])
        .where('id', '=', board)
        .executeTakeFirstOrThrow();
      const saved = await transaction
        .updateTable('board')
        .set((builder) => ({ ...columnsFor(patch), version: builder('version', '+', 1) }))
        .where('id', '=', board)
        .where('version', '=', knownVersion)
        .returning('version')
        .executeTakeFirst();
      if (saved !== undefined) await this.follow(transaction, { board, account, before }, patch);
      return saved;
    });
    if (changed === undefined) throw new ProblemException('version_mismatch');
    this.bus.tellBoard(board, { type: 'changed', version: changed.version });
    return this.details(board, account);
  }

  /** What else a change of the settings brings with it. */
  private async follow(
    transaction: DatabaseTransaction,
    { board, account, before }: Changed,
    { name, recordsChanges, exportRight }: BoardPatch,
  ): Promise<void> {
    // Nobody can want to keep what the board does not show any more.
    if (recordsChanges === false) await forgetMarks(transaction, board);
    if (name !== undefined) await setName(transaction, board, name);
    if (name !== undefined && name !== before.name) {
      const origin = { by: account, at: this.clock.now() };
      await recordEvent(transaction, board, { kind: 'renamed', name }, origin);
    }
    if (exportRight !== undefined && exportRight !== before.exportRight) {
      await this.auditLog.record(transaction, {
        actor: account,
        action: 'board.export_changed',
        target: { type: 'board', id: board },
        before: before.exportRight,
        after: exportRight,
      });
    }
  }

  async mark(board: Id, account: Id): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await this.access.requireLasting(board, account, 'view', transaction);
      await transaction
        .insertInto('favorite')
        .values({ account_id: account, board_id: board })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
  }

  async unmark(board: Id, account: Id): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await this.access.require(board, account, 'view', transaction);
      await transaction
        .deleteFrom('favorite')
        .where('account_id', '=', account)
        .where('board_id', '=', board)
        .execute();
    });
  }

  async visit(board: Id, { person, role }: Session, { view }: BoardVisit): Promise<void> {
    const now = this.clock.now();
    const seen = JSON.stringify(view);
    const isKept = await this.database.transaction().execute(async (transaction) => {
      if (await this.access.isVisiting(board, person.id, transaction)) return false;
      if (role === 'link_guest') {
        await transaction
          .updateTable('guest')
          .set({ view: seen })
          .where('id', '=', person.id)
          .execute();
      } else {
        const visit = { visited_at: now, view: seen };
        await transaction
          .insertInto('board_visit')
          .values({ account_id: person.id, board_id: board, ...visit })
          .onConflict((conflict) => conflict.columns(['account_id', 'board_id']).doUpdateSet(visit))
          .execute();
      }
      return true;
    });
    if (isKept) await noteUse(this.database, board, now);
  }
}
