import { Logger } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import type { BoardHint } from '../bus/hints.ts';
import type { BoardNumbers } from '../document/documents.ts';
import type { Connection } from '../live/connection.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';
import { describeError } from '../log.ts';
import type { Notifications } from '../notifications/notifications.ts';
import type { Comments } from './comments.ts';

/** What everybody in the room has been told. */
interface Told {
  readonly version: number;
  readonly visible: ReadonlySet<Id>;
  readonly hasObjects: boolean;
}

/** Tells everybody on a board about changed comments, and each person about own notifications. */
export class TalkRoom implements RoomExtension {
  readonly accepts = [];
  private readonly logger = new Logger(TalkRoom.name);
  /** `null` before the first look. */
  private told: Told | null = null;
  private seq: number | null = null;
  private readonly marks = new Map<Id, string>();
  private lane: Promise<unknown> = Promise.resolve();

  private readonly room: ExtendedRoom;
  private readonly comments: Comments;
  private readonly notifications: Notifications;

  constructor(room: ExtendedRoom, comments: Comments, notifications: Notifications) {
    this.room = room;
    this.comments = comments;
    this.notifications = notifications;
  }

  /** The browser loads the comments after this message. Every later change is sent to it. */
  async greeted(connection: Connection): Promise<void> {
    if (this.told === null) await this.look();
    connection.send({
      type: 'notified',
      unread: await this.notifications.unreadOf(connection.account),
    });
  }

  receive(): Promise<void> {
    return Promise.resolve();
  }

  hint(hint: BoardHint): void {
    if (hint.type !== 'talk' || this.told === null || hint.version <= this.told.version) return;
    this.look().catch((error: unknown) => {
      // The regular comparison repairs it.
      this.logger.warn('comments not distributed', describeError(error));
    });
  }

  async compare({ seq, talkVersion }: BoardNumbers): Promise<void> {
    if (this.told === null) return;
    const mayMatter = this.told.hasObjects && seq !== this.seq;
    if (talkVersion !== this.told.version || mayMatter) await this.look();
    this.seq = seq;
  }

  rightChanged(): void {
    // Whoever may be here may read the comments.
  }

  left({ account }: Connection): void {
    const isStillHere = [...this.room.connections].some((other) => other.account === account);
    if (!isStillHere) this.marks.delete(account);
  }

  close(): void {
    // Nothing keeps running.
  }

  /** One after the other, so that nothing is told twice. */
  private look(): Promise<void> {
    const look = this.lane.then(() => this.tellNews());
    this.lane = look.catch(() => undefined);
    return look;
  }

  private async tellNews(): Promise<void> {
    const { board } = this.room;
    const { version, visible, hasObjects } = await this.comments.stateOf(board);
    const before = this.told;
    const now = new Set(visible.map(({ id }) => id));
    if (before !== null) {
      const changed = visible
        .filter((thread) => thread.version > before.version || !before.visible.has(thread.id))
        .map(({ id }) => id);
      const removed = [...before.visible].filter((id) => !now.has(id));
      if (changed.length > 0 || removed.length > 0) {
        const named = await this.comments.read(board, changed);
        this.room.broadcast({ type: 'threads', ...named, removed });
      }
      if (version > before.version) await this.tellUnread();
    }
    this.told = { version, visible: now, hasObjects };
  }

  private async tellUnread(): Promise<void> {
    const people = [...new Set([...this.room.connections].map(({ account }) => account))];
    const marks = await this.notifications.marksOf(people);
    for (const person of people) {
      const mark = marks.get(person) ?? '';
      if (mark === (this.marks.get(person) ?? '')) continue;
      this.marks.set(person, mark);
      const unread = await this.notifications.unreadOf(person);
      for (const connection of this.room.connections) {
        if (connection.account !== person || connection.phase !== 'live') continue;
        connection.send({ type: 'notified', unread });
      }
    }
  }
}
