import type { Id } from '@zukumi/model';

/** Until when there is nothing to do for a board. Keeps only pauses that go on. */
export class Pauses {
  private readonly until = new Map<Id, number>();

  get size(): number {
    return this.until.size;
  }

  has(board: Id, now: Date): boolean {
    return now.getTime() < (this.until.get(board) ?? 0);
  }

  start(board: Id, now: Date, durationMs: number): void {
    for (const [each, end] of this.until) if (end <= now.getTime()) this.until.delete(each);
    this.until.set(board, now.getTime() + durationMs);
  }
}
