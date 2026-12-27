import { Inject, Injectable } from '@nestjs/common';
import {
  idSchema,
  isGuest,
  limits,
  type BoardCreate,
  type BoardDates,
  type BoardDetails,
  type BoardPatch,
  type BoardSummary,
  type BoardVisit,
  type FoundBoard,
  type Id,
  type Page,
} from '@zukumi/model';
import { sql } from 'kysely';
import { z } from 'zod';
import { BoardAccess, type CurrentRight } from '../access/board-access.ts';
import { othersWithAccess } from '../access/others-with-access.ts';
import { AuditLog } from '../audit/audit-log.ts';
import { Bus } from '../bus/bus.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { recordEvent } from '../events/record-event.ts';
import { forgetMarks } from '../object-info/record-marks.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { ProblemException } from '../http/problem.ts';
import type { Session } from '../identity/sessions.ts';
import { boardsWith, setName, type WantedText } from '../search/board-texts.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { createdBoard, insertBoard } from './new-board.ts';
import { known, placesOf } from './places.ts';

const positionSchema = z.object({
  visitedAt: z.iso
    .datetime()
    .transform((time) => new Date(time))
    .nullable(),
  id: idSchema,
});

export interface BoardFilter {
  readonly team?: Id | undefined;
  readonly project?: Id | undefined;
  /** Boards that contain a text, without case and accents. */
  readonly contains?: WantedText | undefined;
}

/** 90 days after the notice. Whoever opens the board keeps it, even before the notice is taken back. */
const discardTime = sql<Date | null>`
  case when board.last_used_month < date_trunc('month', board.unused_notice_at at time zone 'UTC')
    then board.unused_notice_at + interval '90 days'
  end
`;

@Injectable()
export class Boards {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(Bus) private readonly bus: Bus,
    @Inject(PresentPeople) private readonly presentPeople: PresentPeople,
    @Inject(AuditLog) private readonly auditLog: AuditLog,
  ) {}

  /** Last visited first, boards without a visit at the end. */
  async list(
    account: Id,
    { team, project, contains }: BoardFilter,
    cursor: string | undefined,
  ): Promise<Page<BoardSummary>> {
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.database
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
      .$if(team !== undefined, (query) => query.where('board.team_id', '=', team ?? null))
      .$if(project !== undefined, (query) => query.where('board.project_id', '=', project ?? null))
      .$if(contains !== undefined, (query) =>
        query.where(
          'board.id',
          'in',
          boardsWith(this.database, contains ?? { folded: '', isNameOnly: true }),
        ),
      )
      .$if(after !== null, (query) =>
        query.where((builder) => {
          const visitedAt = after?.visitedAt ?? null;
          const laterId = builder('board.id', '>', after?.id ?? '');
          if (visitedAt === null)
            return builder.and([builder('visit.visited_at', 'is', null), laterId]);
          return builder.or([
            builder('visit.visited_at', '<', visitedAt),
            builder.and([builder('visit.visited_at', '=', visitedAt), laterId]),
            builder('visit.visited_at', 'is', null),
          ]);
        }),
      )
      .orderBy('visit.visited_at', (order) => order.desc().nullsLast())
      .orderBy('board.id')
      .limit(limits.itemsPerPage + 1)
      .execute();
    const ids = rows.map(({ id }) => id);
    const [present, rights, places] = await Promise.all([
      this.presentPeople.on(ids),
      this.access.rightsOn(ids, account),
      placesOf(this.database, ids, account),
    ]);
    return toPage(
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
      ({ id, visitedAt }) => ({ id, visitedAt }),
    );
  }

  async create(session: Session, key: Id, board: BoardCreate): Promise<BoardDetails> {
    const { person } = session;
    const id =
      (await this.database
        .transaction()
        .execute((transaction) => insertBoard(transaction, session, key, board))) ??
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
    const { name, ...settings } = patch;
    const { language, authorDisplay, exportRight, allowsAssigning, recordsChanges, startView } =
      settings;
    const action = Object.keys(settings).length === 0 ? 'change_board' : 'change_settings';
    const changed = await this.access.change(board, account, action, async (transaction) => {
      await this.access.requireLasting(board, account, action, transaction);
      const stored = await transaction
        .selectFrom('board')
        .select(['name', 'export_right as exportRight'])
        .where('id', '=', board)
        .executeTakeFirstOrThrow();
      const saved = await transaction
        .updateTable('board')
        .set((builder) => ({
          ...(name !== undefined && { name }),
          ...(language !== undefined && { language }),
          ...(authorDisplay !== undefined && { author_display: authorDisplay }),
          ...(exportRight !== undefined && { export_right: exportRight }),
          ...(allowsAssigning !== undefined && { allows_assigning: allowsAssigning }),
          ...(recordsChanges !== undefined && { records_changes: recordsChanges }),
          ...(startView !== undefined && {
            start_view: startView === null ? null : JSON.stringify(startView),
          }),
          version: builder('version', '+', 1),
        }))
        .where('id', '=', board)
        .where('version', '=', knownVersion)
        .returning('version')
        .executeTakeFirst();
      // Nobody can want to keep what the board does not show any more.
      if (saved !== undefined && recordsChanges === false) await forgetMarks(transaction, board);
      if (saved !== undefined && name !== undefined) {
        await setName(transaction, board, name);
        if (name !== stored.name) {
          const origin = { by: account, at: this.clock.now() };
          await recordEvent(transaction, board, { kind: 'renamed', name }, origin);
        }
      }
      if (saved !== undefined && exportRight !== undefined && exportRight !== stored.exportRight) {
        await this.auditLog.record(transaction, {
          actor: account,
          action: 'board.export_changed',
          target: { type: 'board', id: board },
          before: stored.exportRight,
          after: exportRight,
        });
      }
      return saved;
    });
    if (changed === undefined) throw new ProblemException('version_mismatch');
    this.bus.tellBoard(board, { type: 'changed', version: changed.version });
    return this.details(board, account);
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
    if (!isKept) return;
    const month = sql<string>`date_trunc('month', ${now}::timestamptz at time zone 'UTC')::date`;
    await this.database
      .updateTable('board')
      .set({ last_used_month: month })
      .where('id', '=', board)
      .where('last_used_month', 'is distinct from', month)
      .execute();
  }
}
