import {
  clearContents,
  deleteOperations,
  tiedToFixed,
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
  /** Before it is turned. Only the canvas knows how high a text is, `undefined` if it does not. */
  heightOf: (object: Id) => number | undefined;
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
