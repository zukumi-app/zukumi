import { randomInt, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { BoardReports, Report } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import type { Session } from '../identity/sessions.ts';
import { commentsIn, threadOf } from '../talk/comment-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { hiddenObjects } from '../withheld/withheld-store.ts';
import { Moderation } from '../workshop/moderation.ts';
import { needsOf } from '../needs.ts';

/** Up to chance, so that nobody can connect a report with what somebody was just doing. */
const shortestDelayMs = 60_000;
const longestDelayMs = 5 * 60_000;

interface ReportsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly access: BoardAccess;
  readonly documents: Documents;
  readonly moderation: Moderation;
  readonly limits: RequestLimits;
  readonly bus: Bus;
}
export const reportsNeeds = needsOf<ReportsNeeds>('Reports', {
  database: DATABASE,
  clock: CLOCK,
  access: BoardAccess,
  documents: Documents,
  moderation: Moderation,
  limits: RequestLimits,
  bus: Bus,
});

/** What somebody has reported. Neither the database nor an answer says who. */
@Injectable()
export class Reports {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;
  private readonly documents: Documents;
  private readonly moderation: Moderation;
  private readonly limits: RequestLimits;
  private readonly bus: Bus;

  constructor(
    @reportsNeeds.injected
    { database, clock, access, documents, moderation, limits, bus }: ReportsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
    this.documents = documents;
    this.moderation = moderation;
    this.limits = limits;
    this.bus = bus;
  }

  /** Several reports of the same thing count as one until somebody has dealt with it. */
  async report(board: Id, { person }: Session, reported: Report): Promise<void> {
    await this.access.require(board, person.id, 'view');
    if (!this.limits.objectReportsPerPerson.take(person.id)) {
      throw new ProblemException('rate_limited');
    }
    if (!(await this.isThere(board, reported))) throw new ProblemException('not_found');
    const about =
      'object' in reported
        ? { object_id: reported.object }
        : { thread_id: reported.thread, comment_id: reported.comment };
    const delay = randomInt(shortestDelayMs, longestDelayMs);
    await this.database.transaction().execute(async (transaction) => {
      await this.access.require(board, person.id, 'view', transaction);
      await transaction
        .insertInto('report')
        .values({
          ...{ object_id: null, thread_id: null, comment_id: null },
          ...about,
          id: randomUUID(),
          board_id: board,
          shown_at: new Date(this.clock.now().getTime() + delay),
          resolved_at: null,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
  }

  /** Without a time, because in a small group it would tell who was there. */
  async list(board: Id, session: Session): Promise<BoardReports> {
    await this.moderation.requireModerating(board, session);
    const rows = await this.database
      .selectFrom('report')
      .leftJoin('comment', 'comment.id', 'report.comment_id')
      .leftJoin('comment_thread as thread', 'thread.id', 'report.thread_id')
      .select(['report.id', 'report.object_id', 'report.thread_id', 'report.comment_id'])
      .select('thread.object_id as anchor')
      .where('report.board_id', '=', board)
      .where('report.resolved_at', 'is', null)
      .where('report.shown_at', '<=', this.clock.now())
      .where('comment.deleted_at', 'is', null)
      .orderBy('report.shown_at', 'desc')
      .orderBy('report.id')
      .execute();
    const objects = rows.flatMap(({ object_id: object, anchor }) => object ?? anchor ?? []);
    const existing = await this.documents.existing(board, objects);
    const hidden = await hiddenObjects(this.database, board, objects);
    // Whatever has been deleted needs nobody any more.
    const reports = rows.flatMap((row): BoardReports['reports'] => {
      const { id, object_id: object, anchor, thread_id: thread, comment_id: comment } = row;
      if (object !== null) {
        const isHidden = hidden.has(object);
        return isHidden || existing.has(object)
          ? [{ id, object, ...(isHidden && { isHidden }) }]
          : [];
      }
      if (anchor !== null && !existing.has(anchor)) return [];
      return thread === null || comment === null ? [] : [{ id, thread, comment }];
    });
    return { reports };
  }

  /** Somebody has dealt with it. The same thing can be reported again. */
  async resolve(board: Id, session: Session, report: Id): Promise<void> {
    await this.database.transaction().execute(async (transaction) => {
      await this.moderation.requireModerating(board, session, transaction);
      const now = this.clock.now();
      const { numUpdatedRows } = await transaction
        .updateTable('report')
        .set({ resolved_at: now })
        .where('board_id', '=', board)
        .where('id', '=', report)
        .where('resolved_at', 'is', null)
        .where('shown_at', '<=', now)
        .executeTakeFirst();
      if (numUpdatedRows === 0n) throw new ProblemException('not_found');
    });
    this.bus.tellBoard(board, { type: 'reports' });
  }

  /** Whether the person can see it. Comments on a missing object are missing as well. */
  private async isThere(board: Id, reported: Report): Promise<boolean> {
    if ('object' in reported) return this.isOnBoard(board, reported.object);
    const thread = await threadOf(this.database, board, reported.thread);
    if (thread === null) return false;
    const comments = await commentsIn(this.database, [thread.id]);
    const comment = comments.find(({ id }) => id === reported.comment);
    if (comment?.deleted_at !== null) return false;
    return thread.object_id === null || this.isOnBoard(board, thread.object_id);
  }

  /** Waits until everybody may see the board, so that nobody learns about an object any earlier. */
  private async isOnBoard(board: Id, object: Id): Promise<boolean> {
    return this.documents.read(board, ({ objects }) => objects.has(object));
  }
}
