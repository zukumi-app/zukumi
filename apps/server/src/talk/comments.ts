import { Inject, Injectable } from '@nestjs/common';
import {
  can,
  isGuest,
  limits,
  mentionedIn,
  type BoardComments,
  type CommentBody,
  type CommentCreate,
  type Id,
  type PersonRef,
  type Right,
  type Thread,
  type ThreadCreate,
} from '@zukumi/model';
import { sql } from 'kysely';
import { BoardAccess } from '../access/board-access.ts';
import { candidatesFor } from '../access/candidates.ts';
import { Bus } from '../bus/bus.ts';
import { PresentPeople } from '../bus/present-people.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Documents } from '../document/documents.ts';
import { ProblemException } from '../http/problem.ts';
import { RequestLimits } from '../http/request-limits.ts';
import { knownPeople } from '../identity/people.ts';
import type { Session } from '../identity/sessions.ts';
import { setComment } from '../search/board-texts.ts';
import { Notifications } from '../notifications/notifications.ts';
import { refuseWhileIncognito } from '../rounds/round-store.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import {
  commentsIn,
  countTalkChange,
  insertComment,
  peopleIn,
  readThreads,
  sizeOfTalk,
  talkVersionOf,
  threadMarks,
  threadOf,
  type StoredComment,
  type StoredThread,
  type ThreadMark,
} from './comment-store.ts';

export interface TalkState {
  /** Number of the last change. */
  readonly version: number;
  /** What everybody on the board may see right now. */
  readonly visible: readonly ThreadMark[];
  /** Whether changes of the board can show or hide comments. */
  readonly hasObjects: boolean;
}

/** One comment and where it belongs. */
interface Place {
  readonly board: Id;
  readonly thread: Id;
  readonly comment: Id;
}

/** What a change of the comments may use while the board is locked. */
interface Writing {
  readonly transaction: Database;
  readonly right: Right;
  readonly now: Date;
}

/** Comments of a board. They are no part of the document and are the same for everybody. */
@Injectable()
export class Comments {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BoardAccess) private readonly access: BoardAccess,
    @Inject(Bus) private readonly bus: Bus,
    @Inject(Documents) private readonly documents: Documents,
    @Inject(Notifications) private readonly notifications: Notifications,
    @Inject(PresentPeople) private readonly presentPeople: PresentPeople,
    @Inject(RequestLimits) private readonly requestLimits: RequestLimits,
  ) {}

  async list(board: Id, person: Id): Promise<BoardComments> {
    await this.access.require(board, person, 'view');
    const { visible } = await this.stateOf(board);
    const ids = visible.map(({ id }) => id);
    const { threads, people } = await this.read(board, ids);
    const marks = await this.database
      .selectFrom('comment_read')
      .select(['thread_id as thread', 'read_until as until'])
      .where('person_id', '=', person)
      .where('thread_id', '=', sql<Id>`any(${ids}::uuid[])`)
      .execute();
    const readUntil = marks.map(({ thread, until }) => [thread, until.toISOString()] as const);
    return { threads, people, readUntil: Object.fromEntries(readUntil) };
  }

  /** Whom the person can mention. Guests only learn who is on the board right now. */
  async mentionable(
    board: Id,
    { person, role }: Pick<Session, 'person' | 'role'>,
  ): Promise<PersonRef[]> {
    await this.access.require(board, person.id, 'comment');
    const candidates = isGuest(role)
      ? ((await this.presentPeople.on([board])).get(board) ?? []).map(({ id }) => id)
      : await candidatesFor(this.database, board);
    const others = candidates.filter((id) => id !== person.id);
    return this.refsOf(await this.withAccess(this.database, board, others));
  }

  /** Can be repeated with the same ids. */
  async start(
    board: Id,
    person: Id,
    { id: thread, comment, anchor, body }: ThreadCreate,
  ): Promise<Thread> {
    await this.access.require(board, person, 'comment');
    this.countComment(person);
    // Not under the lock, because reading the board may have to wait for somebody who writes.
    if (anchor.type === 'object' && !(await this.isOnBoard(board, anchor.object))) {
      throw new ProblemException('not_found');
    }
    const place = { board, thread, comment };
    await this.write(board, person, async ({ transaction, now }) => {
      if (await isRepeated(transaction, place, person)) return false;
      await requireNewThread(transaction, board, thread);
      await transaction
        .insertInto('comment_thread')
        .values({
          id: thread,
          board_id: board,
          object_id: anchor.type === 'object' ? anchor.object : null,
          place: anchor.type === 'point' ? JSON.stringify(anchor.at) : null,
          created_at: now,
          version: await countTalkChange(transaction, board),
        })
        .execute();
      await insertComment(transaction, thread, { id: comment, author: person, body }, now);
      await requireRoom(transaction, board);
      const object = anchor.type === 'object' ? anchor.object : null;
      await setComment(transaction, board, { id: comment, object, body });
      await this.notifyMentioned(transaction, place, person, mentionedIn(body));
      return true;
    });
    return this.one(board, thread);
  }

  /** Can be repeated with the same id. */
  async reply(
    board: Id,
    person: Id,
    thread: Id,
    { id: comment, body }: CommentCreate,
  ): Promise<Thread> {
    const place = { board, thread, comment };
    return this.changeThread(board, person, thread, async ({ transaction, now }, { object_id }) => {
      if (await isRepeated(transaction, place, person)) return false;
      this.countComment(person);
      const earlier = await commentsIn(transaction, [thread]);
      if (earlier.length >= limits.commentsPerThread) throw new ProblemException('quota_exceeded');
      await insertComment(transaction, thread, { id: comment, author: person, body }, now);
      await requireRoom(transaction, board);
      await setComment(transaction, board, { id: comment, object: object_id, body });
      const mentioned = mentionedIn(body);
      await this.notifyMentioned(transaction, place, person, mentioned);
      // Whoever is mentioned gets one notification and not two.
      const authors = earlier
        .filter(
          ({ deleted_at, author_id }) => deleted_at === null && !mentioned.includes(author_id),
        )
        .map(({ author_id }) => author_id);
      const readers = await this.withAccess(transaction, board, [...new Set(authors)]);
      await this.notify(transaction, 'reply', place, person, readers);
      return true;
    });
  }

  /** Only what somebody has written themselves. */
  async edit(board: Id, person: Id, thread: Id, comment: Id, body: CommentBody): Promise<Thread> {
    return this.changeThread(board, person, thread, async ({ transaction, now }, { object_id }) => {
      const stored = await requireComment(transaction, thread, comment);
      if (stored.author_id !== person) throw new ProblemException('forbidden');
      if (stored.deleted_at !== null) throw new ProblemException('not_found');
      this.countComment(person);
      await transaction
        .updateTable('comment')
        .set({ body: JSON.stringify(body), edited_at: now })
        .where('id', '=', comment)
        .execute();
      await requireRoom(transaction, board);
      await setComment(transaction, board, { id: comment, object: object_id, body });
      // Whoever was mentioned before knows about it, and may have lost access by now.
      const before = mentionedIn(stored.body);
      const added = mentionedIn(body).filter((mentioned) => !before.includes(mentioned));
      await this.notifyMentioned(transaction, { board, thread, comment }, person, added);
      return true;
    });
  }

  async remove(board: Id, person: Id, thread: Id, comment: Id): Promise<void> {
    await this.changeThread(board, person, thread, async ({ transaction, right, now }) => {
      const stored = await requireComment(transaction, thread, comment);
      if (stored.author_id !== person && !can(right, 'delete_comments')) {
        throw new ProblemException('forbidden');
      }
      if (stored.deleted_at !== null) return false;
      await transaction
        .updateTable('comment')
        .set({ deleted_at: now, deleted_by: person })
        .where('id', '=', comment)
        .execute();
      return true;
    });
  }

  /** Undoes a deletion. Only for the person who has deleted the comment. */
  async restore(board: Id, person: Id, thread: Id, comment: Id): Promise<Thread> {
    return this.changeThread(board, person, thread, async ({ transaction }) => {
      const stored = await requireComment(transaction, thread, comment);
      if (stored.deleted_at === null) return false;
      if (stored.deleted_by !== person) throw new ProblemException('forbidden');
      await transaction
        .updateTable('comment')
        .set({ deleted_at: null, deleted_by: null })
        .where('id', '=', comment)
        .execute();
      await requireRoom(transaction, board);
      return true;
    });
  }

  async resolve(board: Id, person: Id, thread: Id, isResolved: boolean): Promise<Thread> {
    return this.changeThread(board, person, thread, async ({ transaction, now }, stored) => {
      if ((stored.resolved_at !== null) === isResolved) return false;
      await transaction
        .updateTable('comment_thread')
        .set({ resolved_at: isResolved ? now : null })
        .where('id', '=', thread)
        .execute();
      return true;
    });
  }

  /** Never goes back, whatever order the requests of several tabs arrive in. */
  async markAsRead(board: Id, person: Id, thread: Id, until: Date): Promise<void> {
    await this.access.require(board, person, 'view');
    await this.requireVisible(board, thread);
    const now = this.clock.now();
    await this.database.transaction().execute(async (transaction) => {
      if (await this.access.isVisiting(board, person, transaction)) return;
      await transaction
        .insertInto('comment_read')
        .values({ person_id: person, thread_id: thread, read_until: until < now ? until : now })
        .onConflict((conflict) =>
          conflict.columns(['person_id', 'thread_id']).doUpdateSet({
            read_until: sql`greatest(comment_read.read_until, excluded.read_until)`,
          }),
        )
        .execute();
    });
  }

  /** Comments on objects that are deleted or withheld stay unmentioned until the object is back. */
  async stateOf(board: Id): Promise<TalkState> {
    // The version comes first. A change in between is then found once more and never missed.
    const version = await talkVersionOf(this.database, board);
    const marks = await threadMarks(this.database, board);
    const objects = marks.flatMap(({ object }) => object ?? []);
    if (objects.length === 0) return { version, visible: marks, hasObjects: false };
    const existing = await this.documents.existing(board, objects);
    const visible = marks.filter(({ object }) => object === null || existing.has(object));
    return { version, visible, hasObjects: true };
  }

  async read(board: Id, ids: readonly Id[]): Promise<{ threads: Thread[]; people: PersonRef[] }> {
    const threads = await readThreads(this.database, board, ids);
    return { threads, people: await this.refsOf(peopleIn(threads)) };
  }

  private async refsOf(ids: readonly Id[]): Promise<PersonRef[]> {
    const people = await knownPeople(this.database, ids, this.clock.now());
    return [...people.values()].map(({ ref }) => ref);
  }

  private async one(board: Id, id: Id): Promise<Thread> {
    const [thread] = await readThreads(this.database, board, [id]);
    if (thread === undefined) throw new ProblemException('not_found');
    return thread;
  }

  private async isOnBoard(board: Id, object: Id): Promise<boolean> {
    return (await this.documents.existing(board, [object])).has(object);
  }

  /** Comments on a missing object are as unknown as those of another board. */
  private async requireVisible(board: Id, thread: Id): Promise<void> {
    const stored = await threadOf(this.database, board, thread);
    const isVisible =
      stored !== null &&
      (stored.object_id === null || (await this.isOnBoard(board, stored.object_id)));
    if (!isVisible) throw new ProblemException('not_found');
  }

  /** The change tells whether there is anything new. */
  private async changeThread(
    board: Id,
    person: Id,
    thread: Id,
    change: (writing: Writing, stored: StoredThread) => Promise<boolean>,
  ): Promise<Thread> {
    await this.access.require(board, person, 'comment');
    await this.requireVisible(board, thread);
    await this.write(board, person, async (writing) => {
      const { transaction } = writing;
      const stored = await threadOf(transaction, board, thread);
      if (stored === null) throw new ProblemException('not_found');
      if (!(await change(writing, stored))) return false;
      await transaction
        .updateTable('comment_thread')
        .set({ version: await countTalkChange(transaction, board) })
        .where('id', '=', thread)
        .execute();
      return true;
    });
    return this.one(board, thread);
  }

  /** The only way to change comments. */
  private async write(
    board: Id,
    person: Id,
    change: (writing: Writing) => Promise<boolean>,
  ): Promise<void> {
    const version = await this.access.change(
      board,
      person,
      'comment',
      async (transaction, right) => {
        const now = this.clock.now();
        if (!(await change({ transaction, right, now }))) return null;
        // Comes last, so that a repeated request still learns that its comment was saved before.
        await refuseWhileIncognito(transaction, board, now);
        return talkVersionOf(transaction, board);
      },
    );
    if (version !== null) this.bus.tellBoard(board, { type: 'talk', version });
  }

  private countComment(person: Id): void {
    if (this.requestLimits.commentsPerPerson.take(person)) return;
    throw new ProblemException('rate_limited');
  }

  /** Refuses the comment without telling whether somebody is unknown or only has no access. */
  private async notifyMentioned(
    transaction: Database,
    place: Place,
    actor: Id,
    mentioned: readonly Id[],
  ): Promise<void> {
    const reachable = await this.withAccess(transaction, place.board, mentioned);
    if (reachable.length < mentioned.length) throw new ProblemException('invalid_request');
    await this.notify(transaction, 'mention', place, actor, mentioned);
  }

  /** Nobody is notified about what they have done themselves. */
  private async notify(
    transaction: Database,
    kind: 'mention' | 'reply',
    place: Place,
    actor: Id,
    people: readonly Id[],
  ): Promise<void> {
    const recipients = people.filter((person) => person !== actor);
    await this.notifications.add(
      transaction,
      recipients.map((person) => ({ person, kind, actor, ...place })),
    );
  }

  private async withAccess(transaction: Database, board: Id, people: readonly Id[]): Promise<Id[]> {
    const rights = await this.access.rightsOf(board, people, transaction);
    return people.filter((person) => can(rights.get(person)?.right ?? 'none', 'view'));
  }
}

/** Whether exactly this comment was saved before. Any other use of its id is refused. */
async function isRepeated(
  transaction: Database,
  { board, thread, comment }: Place,
  person: Id,
): Promise<boolean> {
  const stored = await transaction
    .selectFrom('comment')
    .innerJoin('comment_thread', 'comment_thread.id', 'comment.thread_id')
    .select(['comment.author_id', 'comment.thread_id', 'comment_thread.board_id'])
    .where('comment.id', '=', comment)
    .executeTakeFirst();
  if (stored === undefined) return false;
  const isSame =
    stored.author_id === person && stored.thread_id === thread && stored.board_id === board;
  if (!isSame) throw new ProblemException('id_taken');
  return true;
}

async function requireNewThread(transaction: Database, board: Id, thread: Id): Promise<void> {
  const taken = await transaction
    .selectFrom('comment_thread')
    .select('id')
    .where('id', '=', thread)
    .executeTakeFirst();
  if (taken !== undefined) throw new ProblemException('id_taken');
  const { threads } = await transaction
    .selectFrom('comment_thread')
    .select((builder) => builder.fn.countAll<number>().as('threads'))
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  if (threads >= limits.threadsPerBoard) throw new ProblemException('quota_exceeded');
}

/** Comes after the change, which is undone if there is too much now. */
async function requireRoom(transaction: Database, board: Id): Promise<void> {
  if ((await sizeOfTalk(transaction, board)) <= limits.commentCharactersPerBoard) return;
  throw new ProblemException('quota_exceeded');
}

async function requireComment(
  transaction: Database,
  thread: Id,
  comment: Id,
): Promise<StoredComment> {
  const stored = await transaction
    .selectFrom('comment')
    .selectAll()
    .where('id', '=', comment)
    .where('thread_id', '=', thread)
    .executeTakeFirst();
  if (stored === undefined) throw new ProblemException('not_found');
  return stored;
}
