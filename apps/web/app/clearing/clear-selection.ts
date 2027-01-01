import {
  clearContents,
  onlyConfirmed,
  withContent,
  type BoardObject,
  type Clearing,
  type Id,
} from '@zukumi/model';
import type { BoardSession } from '../connection/board-session';
import type { TextTools } from '../connection/session-contract';
import { saveVersion } from '../versions/routes';
import { NoteReactionsStep } from './note-reactions-step';

export interface ClearingSurroundings {
  readonly board: Id;
  session: () => Pick<BoardSession, 'view' | 'perform' | 'textTools'> | null;
  hasReactions: (note: Id) => boolean;
  /** Reactions could not follow undo or redo. */
  failed: (error: unknown) => void;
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
    const confirmed = this.#plan(tools);
    await saveVersion(board, null);
    const reactions = new NoteReactionsStep(board, confirmed.reactions, failed);
    try {
      await reactions.clear();
    } catch (error) {
      reactions.undo();
      throw error;
    }
    // What others have written meanwhile is not secured and stays.
    const plan = onlyConfirmed(this.#plan(tools), confirmed);
    this.#around.session()?.perform({
      operations: plan.operations,
      texts: plan.contents.map(({ object, field, after }) => ({ object, field, content: after })),
      contents: plan.contents,
      selectBefore: this.#chosen,
      selectAfter: this.#chosen,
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
    const { hasReactions } = this.#around;
    return clearContents(objects, { hasReactions, contentUpdate });
  }
}

/** The list of reactions may not know yet that they have gone, or know it already. */
function countsOf({ cleared, kept }: Clearing, reacted: readonly Id[] = []): ClearingCounts {
  return { cleared: new Set([...cleared, ...reacted]).size, kept: kept.length };
}
