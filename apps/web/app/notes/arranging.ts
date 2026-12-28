import type { Engine, View } from '@zukumi/engine';
import {
  emptyTextField,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type OwnText,
  type Point,
} from '@zukumi/model';
import { previewOf, titleText, type ArrangementPlan, type Size } from './column-plan';

/** The part of the board that is needed here. */
export interface ArrangingBoard {
  readonly engine: Pick<Engine, 'freePlaceForFrames'> & {
    readonly camera: Pick<Engine['camera'], 'view' | 'include' | 'jumpTo'>;
  };
  readonly session: { readonly view: DocumentView } | null;
  preview: (source: 'arrange', objects: readonly BoardObject[]) => void;
  perform: (
    operations: readonly Operation[],
    select: readonly Id[],
    texts: readonly OwnText[],
  ) => void;
}

/** Shows how many notes will lie before anything changes. */
export class Arranging {
  readonly #board: () => ArrangingBoard | null;
  #plan: ArrangementPlan | null = null;
  /** Where the person was before the preview moved the view. */
  #viewBefore: View | null = null;

  constructor(board: () => ArrangingBoard | null) {
    this.#board = board;
  }

  freePlace(size: Size): Point {
    return this.#board()?.engine.freePlaceForFrames(size) ?? { x: 0, y: 0 };
  }

  preview(plan: ArrangementPlan | null): void {
    const board = this.#board();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    this.#plan = plan;
    const objects = plan === null ? [] : previewOf(plan, view);
    board.preview('arrange', objects);
    if (objects.length === 0) return;
    const { camera } = board.engine;
    const before = camera.view;
    camera.include(objects.map(({ id }) => id));
    if (camera.view !== before) this.#viewBefore ??= before;
  }

  /** One step for undo. Notes somebody has deleted in the meantime are left out. */
  async confirm(): Promise<void> {
    const plan = this.#plan;
    if (plan === null) return;
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const board = this.#board();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    const moves = plan.moves.filter(({ object }) => view.get(object) !== undefined);
    const titled = plan.frames.filter(({ title }) => title !== '');
    const texts = titled.map(({ operation: { object }, title }): OwnText => {
      return { object, field: 'text', content: titleText(title) };
    });
    const titles = texts.map(({ object, content }): Operation => {
      const update = textUpdateFrom(content, emptyTextField(object));
      return { op: 'text', object, field: 'text', generation: object, update };
    });
    const frames = plan.frames.map(({ operation }) => operation);
    this.#viewBefore = null;
    this.#clear();
    // What lies in the new frames comes along with them.
    const holders = frames.filter(({ kind }) => kind === 'frame');
    const chosen = holders.length > 0 ? holders : [...frames, ...moves];
    board.perform(
      [...frames, ...titles, ...moves],
      chosen.map(({ object }) => object),
      texts,
    );
  }

  /** Takes the preview away and returns to where the person was. */
  giveUp(): void {
    this.#clear();
    if (this.#viewBefore !== null) this.#board()?.engine.camera.jumpTo(this.#viewBefore);
    this.#viewBefore = null;
  }

  #clear(): void {
    this.#plan = null;
    this.#board()?.preview('arrange', []);
  }
}
