import { randomUUID } from 'node:crypto';
import { can, type ClientMessage, type Id } from '@zukumi/model';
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

  constructor(
    private readonly room: ExtendedRoom,
    private readonly clock: Clock,
    private readonly moderation: Moderation,
  ) {}

  async receive(connection: Connection, message: ClientMessage): Promise<void> {
    switch (message.type) {
      case 'hand': {
        const raisedAt = message.isRaised ? this.clock.now().toISOString() : null;
        this.room.changeHand(connection.id, raisedAt);
        break;
      }
      case 'lower_hand':
        // The browser offers it only to whoever has control, so a refusal needs no answer.
        if (!can(connection.right, 'edit_objects')) return;
        if (!(await this.moderation.hasControl(this.room.board, connection.account))) return;
        this.room.changeHand(message.connection, null);
        this.room.publish({ type: 'lower_hand', connection: message.connection });
        break;
      case 'reaction': {
        const now = this.clock.now().getTime();
        if (now - (this.reactedAt.get(connection.id) ?? 0) < reactionPauseMs) return;
        this.reactedAt.set(connection.id, now);
        const { emoji } = message;
        const from = this.room.isQuiet() ? null : connection.id;
        this.room.broadcast({ type: 'reaction', connection: from, emoji });
        this.room.publish({ type: 'reaction', instance: this.instance, connection: from, emoji });
        break;
      }
      default:
        break;
    }
  }

  hint(hint: BoardHint): void {
    switch (hint.type) {
      case 'lower_hand':
        this.room.changeHand(hint.connection, null);
        break;
      case 'reaction': {
        const { instance, emoji } = hint;
        if (instance === this.instance) return;
        // The quiet may begin here a moment earlier than there.
        const connection = this.room.isQuiet() ? null : hint.connection;
        this.room.broadcast({ type: 'reaction', connection, emoji });
        break;
      }
      default:
        break;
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
}
