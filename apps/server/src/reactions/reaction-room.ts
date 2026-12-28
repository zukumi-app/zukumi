import type { BoardHint } from '../bus/hints.ts';
import type { ExtendedRoom, RoomExtension } from '../live/room-extension.ts';

/** Everybody reloads after a notice, so many reactions at once share one. */
const pauseMs = 1_000;

/** Tells everybody on one board that reactions have changed. */
export class ReactionRoom implements RoomExtension {
  readonly accepts = [] as const;
  private pause: NodeJS.Timeout | null = null;
  private hasMore = false;

  private readonly room: ExtendedRoom;

  constructor(room: ExtendedRoom) {
    this.room = room;
  }

  hint({ type }: BoardHint): void {
    if (type !== 'reactions') return;
    if (this.pause === null) this.tellEverybody();
    else this.hasMore = true;
  }

  close(): void {
    if (this.pause !== null) clearTimeout(this.pause);
  }

  async greeted(): Promise<void> {
    // The browser loads the reactions together with the board.
  }

  async receive(): Promise<void> {
    // Reacting is a request, so that it can be repeated safely.
  }

  async compare(): Promise<void> {
    // A lost notice delays a number until the next one and loses nothing.
  }

  rightChanged(): void {
    // Everybody on the board may see the reactions.
  }

  left(): void {
    // Reactions stay when somebody leaves.
  }

  private tellEverybody(): void {
    this.hasMore = false;
    this.room.broadcast({ type: 'changed', area: 'reactions' });
    this.pause = setTimeout(() => {
      this.pause = null;
      if (this.hasMore) this.tellEverybody();
    }, pauseMs);
  }
}
