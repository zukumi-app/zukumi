import { randomUUID } from 'node:crypto';
import { can, type ClientMessage, type Id } from '@zukumi/model';
import type { ReactionEmoji } from '@zukumi/model/service';
import type { BoardHint } from '../bus/hints.ts';
import type { Clock } from '../clock.ts';
import type { Connection } from '../live/connection.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';
import type { Moderation } from './moderation.ts';

/** Faster than anybody needs, slow enough that nobody can cover the board. */
const reactionPauseMs = 300;

/** Raised hands and reactions at the pointer. Nothing of it is ever stored. */
export class MomentRoom implements RoomExtension {
  readonly accepts = ['hand', 'lower_hand', 'reaction'] as const;
  /** Recognises own hints, which come back from the bus. */
  private readonly instance = randomUUID();
  private readonly reactedAt = new Map<Id, number>();

  private readonly room: ExtendedRoom;
  private readonly clock: Clock;
  private readonly moderation: Moderation;

  constructor(room: ExtendedRoom, clock: Clock, moderation: Moderation) {
    this.room = room;
    this.clock = clock;
    this.moderation = moderation;
  }

  async receive(connection: Connection, message: ClientMessage): Promise<void> {
    if (message.type === 'hand') {
      const raisedAt = message.isRaised ? this.clock.now().toISOString() : null;
      this.room.changeHand(connection.id, raisedAt);
    }
    if (message.type === 'lower_hand') await this.lowerHand(connection, message.connection);
    if (message.type === 'reaction') this.react(connection, message.emoji);
  }

  hint(hint: BoardHint): void {
    if (hint.type === 'lower_hand') this.room.changeHand(hint.connection, null);
    if (hint.type === 'reaction' && hint.instance !== this.instance) {
      // The quiet may begin here a moment earlier than there.
      const connection = this.room.isQuiet() ? null : hint.connection;
      this.room.broadcast({ type: 'reaction', connection, emoji: hint.emoji });
    }
  }

  left({ id }: Connection): void {
    this.reactedAt.delete(id);
  }

  async greeted(): Promise<void> {
    // Raised hands come with the people, and reactions are over at once.
  }

  async compare(): Promise<void> {
    // Nothing is stored, so there is nothing to compare.
  }

  rightChanged(): void {
    // Everybody who sees the board may do this.
  }

  close(): void {
    this.reactedAt.clear();
  }

  private async lowerHand(by: Connection, connection: Id): Promise<void> {
    // The browser offers it only to whoever has control, so a refusal needs no answer.
    if (!can(by.right, 'edit_objects')) return;
    if (!(await this.moderation.hasControl(this.room.board, by.account))) return;
    this.room.changeHand(connection, null);
    this.room.publish({ type: 'lower_hand', connection });
  }

  private react({ id }: Connection, emoji: ReactionEmoji): void {
    const now = this.clock.now().getTime();
    if (now - (this.reactedAt.get(id) ?? 0) < reactionPauseMs) return;
    this.reactedAt.set(id, now);
    const from = this.room.isQuiet() ? null : id;
    this.room.broadcast({ type: 'reaction', connection: from, emoji });
    this.room.publish({ type: 'reaction', instance: this.instance, connection: from, emoji });
  }
}
