import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { can, idSchema, limits, type Id } from '@zukumi/model';
import {
  completePreferences,
  type Notification,
  type NotificationKind,
  type NotificationPage,
  type NotificationsRead,
} from '@zukumi/model/service';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';
import { BoardAccess } from '../access/board-access.ts';
import { hasRight } from '../access/may-read.ts';
import type { Clock } from '../clock.ts';
import { isBehind } from '../database/behind.ts';
import type { Database } from '../database/database.ts';
import { portionsOf } from '../database/portions.ts';
import { decodeCursor, toPage } from '../http/cursor.ts';
import { knownPeople } from '../identity/people.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { Inject } from '../inject.ts';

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

/** Points to something hidden, or to comments on it. */
const isAboutHidden = sql<boolean>`exists (
  select from withheld_object as hidden
  where hidden.board_id = notification.board_id
    and hidden.object_id = coalesce(
      notification.object_id,
      (select object_id from comment_thread where id = notification.thread_id)
    )
)`;

const positionSchema = z.object({
  at: z.iso.datetime().transform((time) => new Date(time)),
  id: idSchema,
});

/** What each person should look at. Only the person itself ever reads it. */
@Injectable()
export class Notifications {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly access: BoardAccess;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(BoardAccess) access: BoardAccess,
  ) {
    this.database = database;
    this.clock = clock;
    this.access = access;
  }

  /**
   * Has to run inside the transaction of what happened. Leaves out what a person has switched off, and
   * returns the ids of the others.
   */
  async add(transaction: Database, wanted: readonly NewNotification[]): Promise<Id[]> {
    if (wanted.length === 0) return [];
    const people = sql<Id>`any(${[...new Set(wanted.map(({ person }) => person))]}::uuid[])`;
    const rows = await transaction
      .selectFrom('preference')
      .select(['account_id as person', 'data'])
      .where('account_id', '=', people)
      .unionAll((query) =>
        query
          .selectFrom('guest')
          .select(['id as person', 'preferences as data'])
          .where('id', '=', people),
      )
      .execute();
    const choices = new Map(
      rows.map(({ person, data }) => [person, completePreferences(data).notifications]),
    );
    const created = wanted.filter(({ person, kind }) => choices.get(person)?.[kind] !== false);
    if (created.length === 0) return [];
    const now = this.clock.now();
    const added = created.map(({ person, kind, board, object, thread, comment, actor }) => ({
      id: randomUUID(),
      person_id: person,
      kind,
      board_id: board,
      object_id: object ?? null,
      thread_id: thread ?? null,
      comment_id: comment ?? null,
      actor_id: actor,
      created_at: now,
    }));
    for (const some of portionsOf(added)) {
      await transaction.insertInto('notification').values(some).execute();
    }
    return added.map(({ id }) => id);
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
      .where(isBehind(after, 'notification.created_at', 'notification.id'))
      .orderBy('notification.created_at', 'desc')
      .orderBy('notification.id')
      .limit(limits.notificationsPerPage + 1)
      .execute();
    const actors = rows.flatMap(({ actor_id: actor }) => actor ?? []);
    const people = await knownPeople(this.database, actors, this.clock.now());
    const answerable = await this.answerableBy(person, rows);
    const page = toPage(
      rows,
      limits.notificationsPerPage,
      (row) =>
        describe(row, {
          by: people.get(row.actor_id ?? '')?.ref ?? null,
          isAnswerable: row.request !== null && answerable.has(row.request),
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
    const rightOf = await this.access.rightsOfPairs(
      open.flatMap(({ board, asking }) => [
        { board, person },
        { board, person: asking },
      ]),
    );
    return new Set(
      open
        .filter(
          ({ board, asking }) =>
            can(rightOf(board, person).right, 'manage_access') &&
            rightOf(board, asking).right === 'none',
        )
        .map(({ request }) => request),
    );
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
      select person_id as person,
        count(*) || ' ' || count(comment.deleted_at)
          || ' ' || count(*) filter (where ${isAboutHidden}) as mark
      from notification left join comment on comment.id = notification.comment_id
      where person_id = any(${people}::uuid[]) and read_at is null
      group by person_id
    `.execute(this.database);
    return new Map(rows.map(({ person, mark }) => [person, mark]));
  }

  /** What the person cannot see right now stays unread until it is back. */
  async markAsRead(person: Id, which: NotificationsRead): Promise<number> {
    await this.database
      .updateTable('notification')
      .set({ read_at: this.clock.now() })
      .where('person_id', '=', person)
      .where('read_at', 'is', null)
      .where('id', 'in', this.relevantTo(person).select('notification.id'))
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
   * hears of requests that nobody can answer. What points to a deleted comment or something hidden comes
   * back with it.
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
      .where((builder) => builder.not(isAboutHidden))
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

interface NotificationRow {
  readonly id: Id;
  readonly kind: NotificationKind;
  readonly created_at: Date;
  readonly read_at: Date | null;
  readonly object_id: Id | null;
  readonly thread_id: Id | null;
  readonly comment_id: Id | null;
  readonly boardId: Id;
  readonly boardName: string;
  readonly team: Id | null;
  readonly isReadable: boolean;
  /** The open request it is about, if there is one. */
  readonly request: Id | null;
}

function describe(
  row: NotificationRow,
  { by, isAnswerable }: { readonly by: Notification['by']; readonly isAnswerable: boolean },
): Notification {
  return {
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
    by,
    ...(row.request !== null && isAnswerable && { request: row.request }),
    ...(!row.isReadable && row.team !== null && { teamWithoutOwner: row.team }),
  };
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
    -- Settles most cases before every member has to be looked at.
    and not exists (
      select from team_member join account on account.id = team_member.account_id
      where team_member.team_id = board.team_id and team_member.role in ('owner', 'admin')
        and account.role <> 'guest' and account.blocked_at is null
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
