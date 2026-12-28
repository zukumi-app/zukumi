import type { Id } from '../base.ts';
import type { BoardObject } from '../objects.ts';
import type { DocumentView } from './index.ts';

/** An own note as far as the board shows it. */
interface OwnNote {
  readonly note: BoardObject;
  readonly isDeleted: boolean;
}

/** Always up to date, because it only asks the board and the notes. */
export class Overlay implements DocumentView {
  readonly #board: DocumentView;
  readonly #kept: ReadonlyMap<Id, OwnNote>;

  constructor(board: DocumentView, kept: ReadonlyMap<Id, OwnNote>) {
    this.#board = board;
    this.#kept = kept;
  }

  get size(): number {
    let { size } = this.#board;
    for (const [id, { isDeleted }] of this.#kept) {
      size += Number(!isDeleted) - Number(this.#board.get(id) !== undefined);
    }
    return size;
  }

  get(id: Id): BoardObject | undefined {
    const kept = this.#kept.get(id);
    if (kept === undefined) return this.#board.get(id);
    return kept.isDeleted ? undefined : kept.note;
  }

  *ids(): Iterable<Id> {
    for (const id of this.#board.ids()) if (!this.#kept.has(id)) yield id;
    for (const [id, { isDeleted }] of this.#kept) if (!isDeleted) yield id;
  }
}
