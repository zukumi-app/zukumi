import { limits, type Id } from '@zukumi/model';
import { clearReactions, restoreReactions } from './routes';

/** Takes reactions away and brings them back, one after the other however fast undo is pressed. */
export class NoteReactionsStep {
  readonly notes: readonly Id[];
  readonly #board: Id;
  readonly #failed: (error: unknown) => void;
  readonly #cleared: Id[] = [];
  #last: Promise<void> = Promise.resolve();

  constructor(board: Id, notes: readonly Id[], failed: (error: unknown) => void) {
    this.#board = board;
    this.notes = notes;
    this.#failed = failed;
  }

  get isEmpty(): boolean {
    return this.notes.length === 0;
  }

  /** Also asks without any reactions, because the server knows whether a round has just begun. */
  async clear(): Promise<void> {
    let from = 0;
    do {
      const part = this.notes.slice(from, from + limits.clearedNotes);
      this.#cleared.push(await clearReactions(this.#board, part));
      from += limits.clearedNotes;
    } while (from < this.notes.length);
  }

  undo(): void {
    this.#then(async () => {
      for (const step of [...this.#cleared]) {
        await restoreReactions(this.#board, step);
        this.#cleared.shift();
      }
    });
  }

  redo(): void {
    this.#then(() => this.clear());
  }

  #then(run: () => Promise<void>): void {
    this.#last = this.#last.then(run).catch(this.#failed);
  }
}
