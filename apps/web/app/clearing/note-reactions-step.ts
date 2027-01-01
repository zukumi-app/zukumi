import { limits, type Id } from '@zukumi/model';
import { clearReactions, restoreReactions } from './routes';

/** Takes reactions away and brings them back, one after the other however fast undo is pressed. */
export class NoteReactionsStep {
  readonly notes: readonly Id[];
  readonly #board: Id;
  readonly #failed: (error: unknown) => void;
  /** One for each request, because a request takes only so many notes. */
  readonly #steps: Id[] = [];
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
    const requests = Math.max(1, Math.ceil(this.notes.length / limits.clearedNotes));
    for (let index = 0; index < requests; index += 1) {
      const from = index * limits.clearedNotes;
      const part = this.notes.slice(from, from + limits.clearedNotes);
      this.#steps[index] = await clearReactions(this.#board, part, this.#steps[index]);
    }
  }

  undo(): void {
    this.#then(async () => {
      for (const step of this.#steps) await restoreReactions(this.#board, step);
    });
  }

  /** Reactions given since the undoing stay. */
  redo(): void {
    this.#then(() => this.clear());
  }

  #then(run: () => Promise<void>): void {
    this.#last = this.#last.then(run).catch(this.#failed);
  }
}
