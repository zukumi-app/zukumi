import type { Engine, ObjectTemplate, View } from '@zukumi/engine';
import type { BoardObject, DocumentView, Id, Operation, OwnText, Point } from '@zukumi/model';
import { highestOrder } from '../connection/adoption';
import { blockSize, newNotes } from './new-notes';
import { tableFrom } from './new-table';
import { creationsOf, previewOf, type PlannedObject } from './new-texts';
import { countNotes, mostNotes, type NoteRows } from './note-rows';
import { creationOf } from './object-creation';

/** What the lines become. */
export type ListTarget = 'notes' | 'table';

/** The part of the board that is needed here. */
export interface ListBoard {
  readonly engine: Pick<Engine, 'freePlace'> & {
    readonly camera: Pick<Engine['camera'], 'view' | 'include' | 'jumpTo'>;
  };
  readonly session: { readonly view: DocumentView } | null;
  preview: (source: 'list', objects: readonly BoardObject[]) => void;
  perform: (
    operations: readonly Operation[],
    select: readonly Id[],
    texts: readonly OwnText[],
  ) => void;
}

export interface ListSurroundings {
  board: () => ListBoard | null;
  templates: () => Readonly<{
    note: ObjectTemplate<'note'>;
    table: ObjectTemplate<'table'>;
  }>;
}

/** Turns lists and tables into objects, which first show as a preview. */
export class ListInsertion {
  readonly #surroundings: ListSurroundings;
  #waiting: readonly PlannedObject[] = [];
  /** Where the person was before the preview moved the view. */
  #viewBefore: View | null = null;

  constructor(surroundings: ListSurroundings) {
    this.#surroundings = surroundings;
  }

  /** Shows on free space what the lines become. */
  preview(rows: NoteRows, target: ListTarget): void {
    const board = this.#surroundings.board();
    const view = board?.session?.view;
    if (board === null || view === undefined) return;
    const planned = this.#plan(rows, target, board, view);
    this.#show(board, planned);
    if (planned.length === 0) return;
    const { camera } = board.engine;
    const before = camera.view;
    camera.include(planned.map(({ operation }) => operation.object));
    if (camera.view !== before) this.#viewBefore ??= before;
  }

  /** Puts everything where the preview shows them. */
  async confirm(): Promise<void> {
    const planned = this.#waiting;
    this.#viewBefore = null;
    await this.#create(planned);
    this.giveUp();
  }

  /** Takes the preview away and returns to where the person was. */
  giveUp(): void {
    const board = this.#surroundings.board();
    if (board === null) return;
    this.#show(board, []);
    if (this.#viewBefore !== null) board.engine.camera.jumpTo(this.#viewBefore);
    this.#viewBefore = null;
  }

  /** Adds one note around a point, without asking. */
  async addAt(text: string, middle: Point): Promise<void> {
    const view = this.#surroundings.board()?.session?.view;
    if (view === undefined) return;
    const rows = [[text]];
    const { width, height } = blockSize(rows, this.#surroundings.templates().note);
    const corner = { x: middle.x - width / 2, y: middle.y - height / 2 };
    await this.#create(this.#notesAt(rows, corner, view));
  }

  /** Nothing if there are more lines than fit. */
  #plan(
    rows: NoteRows,
    target: ListTarget,
    board: ListBoard,
    view: DocumentView,
  ): readonly PlannedObject[] {
    const count = countNotes(rows);
    if (count === 0) return [];
    const { note, table: look } = this.#surroundings.templates();
    if (target === 'notes') {
      const corner = board.engine.freePlace(blockSize(rows, note), 'note');
      return count > mostNotes ? [] : this.#notesAt(rows, corner, view);
    }
    const placeFor: Engine['freePlace'] = (size) => board.engine.freePlace(size);
    const newId = (): Id => crypto.randomUUID();
    const table = tableFrom(rows, look.props, newId);
    if (table === null) return [];
    const operation = creationOf(table.template, newId(), placeFor, { view });
    return [{ operation, texts: table.texts }];
  }

  #notesAt(rows: NoteRows, corner: Point, view: DocumentView): PlannedObject[] {
    return newNotes(rows, corner, {
      template: this.#surroundings.templates().note,
      view,
      above: highestOrder(view),
      newId: () => crypto.randomUUID(),
    });
  }

  #show(board: ListBoard, planned: readonly PlannedObject[]): void {
    this.#waiting = planned;
    board.preview('list', previewOf(planned));
  }

  async #create(planned: readonly PlannedObject[]): Promise<void> {
    if (planned.length === 0) return;
    // Loaded only when it is needed, because it brings the text format along.
    const { textUpdateFrom } = await import('@zukumi/model/text');
    const { operations, texts } = creationsOf(planned, textUpdateFrom);
    const select = planned.map(({ operation }) => operation.object);
    this.#surroundings.board()?.perform(operations, select, texts);
  }
}
