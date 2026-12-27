import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  can,
  completePreferences,
  idSchema,
  limits,
  type Id,
  type Notification,
  type NotificationKind,
  type NotificationPage,
  type NotificationsRead,
} from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { hasRight } from '../access/may-read.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { knownPeople } from '../identity/people.ts';
import { CLOCK, DATABASE } from '../tokens.ts';

export interface NewNotification {
  readonly person: Id;
  readonly kind: NotificationKind;
  readonly board: Id;
  readonly object?: Id;
  readonly thread?: Id;
  readonly comment?: Id;
  /** `null` if the person must not learn who it was. */
  readonly actor: Id | null;
}

const positionSchema = z.object({
  at: z.iso.datetime().transform((time) => new Date(time)),
  id: idSchema,
});

/** What each person should look at. Only the person itself ever reads it. */
@Injectable()
export class Notifications {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
  ) {}

  /** Has to run inside the transaction of what happened. Leaves out what a person has switched off. */
  async add(transaction: Database, wanted: readonly NewNotification[]): Promise<void> {
    if (wanted.length === 0) return;
    const people = [...new Set(wanted.map(({ person }) => person))];
    const rows = await transaction
      .selectFrom('preference')
      .select(['account_id as person', 'data'])
      .where('account_id', 'in', people)
      .unionAll((query) =>
        query
          .selectFrom('guest')
          .select(['id as person', 'preferences as data'])
          .where('id', 'in', people),
      )
      .execute();
    const choices = new Map(
      rows.map(({ person, data }) => [person, completePreferences(data).notifications]),
    );
    const created = wanted.filter(({ person, kind }) => choices.get(person)?.[kind] !== false);
    if (created.length === 0) return;
    const now = this.clock.now();
    await transaction
      .insertInto('notification')
      .values(
        created.map(({ person, kind, board, object, thread, comment, actor }) => ({
          id: randomUUID(),
          person_id: person,
          kind,
          board_id: board,
          object_id: object ?? null,
          thread_id: thread ?? null,
          comment_id: comment ?? null,
          actor_id: actor,
          created_at: now,
        })),
      )
      .execute();
  }

  /** Newest first. */
  async list(person: Id, cursor: string | undefined): Promise<NotificationPage> {
    const after = decodeCursor(positionSchema, cursor);
    const rows = await this.relevantTo(person)
      .innerJoin('board', 'board.id', 'notification.board_id')
      .select([
        'notification.id',
        'notification.kind',
        'notification.created_at',
        'notification.read_at',
        'notification.object_id',
        'notification.thread_id',
        'notification.comment_id',
        'notification.actor_id',
        'board.id as boardId',
        'board.name as boardName',
        'board.team_id as team',
        (builder) => sql<boolean>`${this.access.isReadable(builder, person)}`.as('isReadable'),
        (select) =>
          select
            .selectFrom('access_request as request')
            .select('request.id')
            .whereRef('request.board_id', '=', 'notification.board_id')
            .whereRef('request.account_id', '=', 'notification.actor_id')
            .where('notification.kind', '=', 'access_requested')
            .where('request.answered_at', 'is', null)
            .orderBy('request.asked_at', 'desc')
            .limit(1)
            .as('request'),
      ])
      .$if(after !== null, (query) =>
        query.where((builder) =>
          builder.or([
            builder('notification.created_at', '<', after?.at ?? null),
            builder.and([
              builder('notification.created_at', '=', after?.at ?? null),
              builder('notification.id', '>', after?.id ?? ''),
            ]),
          ]),
        ),
      )
      .orderBy('notification.created_at', 'desc')
      .orderBy('notification.id')
      .limit(limits.notificationsPerPage + 1)
      .execute();
    const people = await knownPeople(
      this.database,
      rows.flatMap(({ actor_id: actor }) => actor ?? []),
      this.clock.now(),
    );
    const answerable = await this.answerableBy(person, rows);
    const page = toPage(
      rows,
      limits.notificationsPerPage,
      (row): Notification => ({
        id: row.id,
        kind: row.kind,
        at: row.created_at.toISOString(),
        isRead: row.read_at !== null,
        board: { id: row.boardId, name: row.boardName },
        target: {
          ...(row.object_id !== null && { object: row.object_id }),
          ...(row.thread_id !== null && { thread: row.thread_id }),
          ...(row.comment_id !== null && { comment: row.comment_id }),
        },
        by: people.get(row.actor_id ?? '')?.ref ?? null,
        ...(row.request !== null && answerable.has(row.request) && { request: row.request }),
        ...(!row.isReadable && row.team !== null && { teamWithoutOwner: row.team }),
      }),
      ({ created_at: at, id }) => ({ at, id }),
    );
    return { ...page, unread: await this.unreadOf(person) };
  }

  /** Those of the open requests that the person decides about and that nobody has settled otherwise. */
  private async answerableBy(
    person: Id,
    rows: readonly { request: Id | null; boardId: Id; actor_id: Id | null }[],
  ): Promise<ReadonlySet<Id>> {
    const open = rows.flatMap(({ request, boardId: board, actor_id: asking }) =>
      request === null || asking === null ? [] : [{ request, board, asking }],
    );
    const answerable = new Set<Id>();
    // One board after the other, because the connections to the database are few.
    for (const board of new Set(open.map((each) => each.board))) {
      const here = open.filter((each) => each.board === board);
      const rights = await this.access.rightsOf(board, [
        person,
        ...here.map(({ asking }) => asking),
      ]);
      if (!can(rights.get(person)?.right ?? 'none', 'manage_access')) continue;
      for (const { request, asking } of here) {
        if (rights.get(asking)?.right === 'none') answerable.add(request);
      }
    }
    return answerable;
  }

  async unreadOf(person: Id): Promise<number> {
    const { unread } = await this.relevantTo(person)
      .select((builder) => builder.fn.countAll<number>().as('unread'))
      .where('notification.read_at', 'is', null)
      .executeTakeFirstOrThrow();
    return unread;
  }

  /**
   * By person, something that changes whenever the number of unread notifications may have changed.
   * One query for everybody, so that only those are counted exactly whom it concerns.
   */
  async marksOf(people: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
    const { rows } = await sql<{ person: Id; mark: string }>`
      select person_id as person, count(*) || ' ' || count(comment.deleted_at) as mark
      from notification left join comment on comment.id = notification.comment_id
      where person_id = any(${people}::uuid[]) and read_at is null
      group by person_id
    `.execute(this.database);
    return new Map(rows.map(({ person, mark }) => [person, mark]));
  }

  async markAsRead(person: Id, which: NotificationsRead): Promise<number> {
    await this.database
      .updateTable('notification')
      .set({ read_at: this.clock.now() })
      .where('person_id', '=', person)
      .where('read_at', 'is', null)
      .where((builder) =>
        'ids' in which
          ? builder('id', 'in', which.ids)
          : builder('created_at', '<=', new Date(which.until)),
      )
      .execute();
    return this.unreadOf(person);
  }

  /**
   * Whoever has lost access learns nothing more about a board, not even its name. Only the administration
   * hears of requests that nobody can answer. What points to a deleted comment comes back with it.
   */
  private relevantTo(person: Id) {
    return this.database
      .selectFrom('notification')
      .where('notification.person_id', '=', person)
      .where((builder) =>
        builder.exists(
          builder
            .selectFrom('board')
            .select('board.id')
            .whereRef('board.id', '=', 'notification.board_id')
            .where((board) =>
              board.or([
                this.access.isReadable(board, person),
                board.and([
                  nobodyDecidesFor(person, this.clock.now()),
                  // Whoever has got access in another way asks for nothing any more.
                  board.not(this.access.isReadable(board, sql.ref<Id>('notification.actor_id'))),
                ]),
              ]),
            ),
        ),
      )
      .where((builder) =>
        builder.not(
          builder.exists(
            builder
              .selectFrom('comment')
              .select('comment.id')
              .whereRef('comment.id', '=', 'notification.comment_id')
              .where('comment.deleted_at', 'is not', null),
          ),
        ),
      );
  }
}

/**
 * For the administration: an open request at a board of a team about which nobody can decide any more.
 * It is gone as soon as somebody can again.
 */
function nobodyDecidesFor(person: Id, now: Date): RawBuilder<boolean> {
  return sql<boolean>`(
    notification.kind = 'access_requested'
    and board.team_id is not null
    and board.trashed_at is null
    and exists (
      select from account
      where id = ${person} and role in ('owner', 'admin') and blocked_at is null
    )
    and exists (
      select from access_request
      where board_id = board.id and account_id = notification.actor_id and answered_at is null
    )
    and not exists (
      select from account as decider
      where decider.blocked_at is null
        and decider.id in (
          select account_id from team_member where team_id = board.team_id
          union all select account_id from board_access where board_id = board.id
          union all select account_id from project_access where project_id = board.project_id
        )
        and ${hasRight(sql.ref('decider.id'), 'full', sql`false`, now)}
    )
  )`;
}
