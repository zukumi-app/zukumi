import type { Engine } from '@zukumi/engine';
import type { BoardObject, Id, Point } from '@zukumi/model';
import type { ContentKind } from '../kinds/new-content';
import type { NewContent } from '../kinds/plain-content';
import { untilLoaded, type AskAgain } from '../loading/retry';
import type { WaitingField } from '../loading/waiting-field';
import { isPluginOn } from '../session/plugins';
import type { Templates } from '../toolbar/templates';
import { loadInsertionTools, loadTextFormat, type InsertionTools } from './insertion-parts';
import type { ListBoard } from './list-insertion';

export interface InsertingBoard extends ListBoard {
  readonly engine: ListBoard['engine'] & Pick<Engine, 'focus' | 'sizeOf'>;
  prepare: (work: Promise<void>) => Promise<void>;
}

export type ChosenTool =
  | 'comment'
  | 'connector'
  | 'frame'
  | 'hand'
  | 'laser'
  | 'note'
  | 'room'
  | 'shape'
  | 'stroke'
  | 'text';

export interface InsertingSurroundings {
  board: () => InsertingBoard | null;
  templates: () => Templates;
  /** Names of the first columns of a kanban board. */
  columnTitles: () => readonly string[];
  /** The person puts it on the canvas next. */
  chooseTool: (tool: ChosenTool) => void;
  choosePictures: () => void;
  chooseTemplate: () => void;
  write: (object: BoardObject, field: string) => void;
  /** Keeps what the person types until the new object can take it. */
  keepTyped: (object: Id) => Pick<WaitingField, 'arrived'>;
  /** Tells the canvas what covers it right now. */
  measureRoom: () => void;
  /** A pad looks like an empty note, so somebody has to say what it is for. */
  explainPad: () => void;
  /** The code for inserting could not be loaded. */
  readonly askAgain: AskAgain;
}

export interface Adding {
  readonly object?: Id;
  /** Free space without one. */
  readonly middle?: Point;
  readonly typed?: Pick<WaitingField, 'arrived'>;
}

/** Puts new objects onto the board. What is on its way counts as not saved from the start. */
export class Adder {
  readonly loadTools: () => Promise<InsertionTools>;
  readonly loadFormat: () => ReturnType<typeof loadTextFormat>;
  readonly #surroundings: InsertingSurroundings;

  constructor(surroundings: InsertingSurroundings) {
    this.#surroundings = surroundings;
    this.loadTools = untilLoaded(loadInsertionTools, surroundings.askAgain);
    this.loadFormat = untilLoaded(loadTextFormat, surroundings.askAgain);
  }

  async prepare(work: Promise<void>): Promise<void> {
    await (this.#surroundings.board()?.prepare(work) ?? work);
  }

  async add(wanted: NewContent | Promise<NewContent>, adding?: Adding): Promise<void> {
    await this.prepare(this.#addNow(wanted, adding));
  }

  async addBlock(kind: ContentKind): Promise<void> {
    const { keepTyped, columnTitles, templates } = this.#surroundings;
    const object = crypto.randomUUID();
    // Nobody writes in a pad, so nothing would ever take the text and the focus over.
    const typed = kind === 'pad' ? null : keepTyped(object);
    const titles = columnTitles();
    const content = this.loadTools().then(({ newContent }) =>
      newContent(kind, templates(), titles, { newId: () => crypto.randomUUID(), isOn: isPluginOn }),
    );
    await this.add(content, { object, ...(typed !== null && { typed }) });
  }

  async #addNow(wanted: NewContent | Promise<NewContent>, adding?: Adding): Promise<void> {
    const { addContent } = await this.loadTools();
    await addContent(
      { surroundings: this.#surroundings, loadFormat: this.loadFormat },
      wanted,
      adding,
    );
  }
}
