import {
  clearContents,
  deleteOperations,
  limits,
  tiedToFixed,
  withContent,
  type BoardObject,
  type Clearing,
  type Id,
} from '@zukumi/model';
import type { BoardSession, TextTools } from '../connection/board-session';
import { saveVersion } from '../versions/routes';
import { clearReactions, restoreReactions } from './routes';

export interface ClearingSurroundings {
  readonly board: Id;
  session(): Pick<BoardSession, 'view' | 'perform' | 'textTools'> | null;
  hasReactions(note: Id): boolean;
  /** Before it is turned. Only the canvas knows how high a text is, `undefined` if it does not. */
  heightOf(object: Id): number | undefined;
  /** Reactions could not follow undo or redo. */
  failed(error: unknown): void;
}

export type ClearingCounts = Readonly<Record<'cleared' | 'kept', number>>;

/** Empties objects for the next group. A frame stands for everything in it. */
export class ClearSelection {
  readonly #around: ClearingSurroundings;
  readonly #chosen: readonly Id[];

  constructor(chosen: readonly Id[], around: ClearingSurroundings) {
    this.#chosen = chosen;
    this.#around = around;
  }

  /** What would happen right now. */
  async count(): Promise<ClearingCounts> {
    const tools = await this.#around.session()?.textTools();
    return tools === undefined ? { cleared: 0, kept: 0 } : countsOf(this.#plan(tools));
  }

  /** Nothing goes before the board has been secured. Everything together is one step for undo. */
  async run(): Promise<ClearingCounts> {
    const { board, failed } = this.#around;
    const tools = await this.#around.session()?.textTools();
    if (tools === undefined) return { cleared: 0, kept: 0 };
    await saveVersion(board, null);
    const reactions = new NoteReactionsStep(board, this.#plan(tools).reactions, failed);
    try {
      await reactions.clear();
    } catch (error) {
      reactions.undo();
      throw error;
    }
    // Others may have gone on working meanwhile.
    const plan = this.#plan(tools);
    const emptied = new Set(plan.emptied);
    const session = this.#around.session();
    session?.perform({
      operations: [
        ...plan.operations,
        ...deleteOperations(emptied, session.view, (id) => this.#around.heightOf(id)),
      ],
      texts: plan.contents.map(({ object, field, after }) => ({ object, field, content: after })),
      contents: plan.contents,
      selectBefore: this.#chosen,
      selectAfter: this.#chosen.filter((id) => !emptied.has(id)),
      ...(!reactions.isEmpty && { aside: reactions }),
    });
    return countsOf(plan, reactions.notes);
  }

  #plan({ contentUpdate }: TextTools): Clearing {
    const view = this.#around.session()?.view;
    const objects: BoardObject[] =
      view === undefined
        ? []
        : [...withContent(this.#chosen, view)].flatMap((id) => view.get(id) ?? []);
    const tied = view === undefined ? new Set<Id>() : tiedToFixed(view);
    const { hasReactions } = this.#around;
    return clearContents(objects, { tied, hasReactions, contentUpdate });
  }
}

/** The list of reactions may not know yet that they have gone, or know it already. */
function countsOf({ cleared, kept }: Clearing, reacted: readonly Id[] = []): ClearingCounts {
  return { cleared: new Set([...cleared, ...reacted]).size, kept: kept.length };
}

/** Takes reactions away and brings them back, one after the other however fast undo is pressed. */
class NoteReactionsStep {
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
