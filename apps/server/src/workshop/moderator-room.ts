import { Logger } from '@nestjs/common';
import type { BoardHint } from '../bus/hints.ts';
import type { Connection } from '../live/connection.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';
import { describeError } from '../log.ts';
import type { Moderation } from './moderation.ts';

/** Tells only people who may moderate that there is something to load again. */
export class ModeratorRoom implements RoomExtension {
  readonly accepts = [] as const;
  private readonly logger = new Logger(ModeratorRoom.name);

  private readonly room: ExtendedRoom;
  private readonly moderation: Moderation;
  private readonly area: 'reports' | 'withheld';

  constructor(room: ExtendedRoom, moderation: Moderation, area: 'reports' | 'withheld') {
    this.room = room;
    this.moderation = moderation;
    this.area = area;
  }

  hint({ type }: BoardHint): void {
    if (type !== this.area) return;
    for (const connection of this.room.connections) {
      this.tell(connection).catch((error: unknown) => {
        this.logger.warn('notice for moderators lost', describeError(error));
      });
    }
  }

  async greeted(): Promise<void> {
    // The browser loads everything of its own accord when it opens the board.
  }

  async receive(): Promise<void> {
    // Changes are requests.
  }

  async compare(): Promise<void> {
    // A lost notice delays the next look and loses nothing.
  }

  rightChanged(): void {
    // The browser learns of its right, and the next request checks it again.
  }

  left(): void {
    // Nothing is kept for single people.
  }

  close(): void {
    // Nothing is waiting.
  }

  /** Everybody else would learn that there is something. */
  private async tell(connection: Connection): Promise<void> {
    if (await this.moderation.mayStillModerate(this.room.board, connection.account)) {
      connection.send({ type: 'changed', area: this.area });
    }
  }
}
