import { dismissNotice, showNotice } from './notices';

/** Offers to take back the last own step. After another one it would take back the wrong step. */
export class UndoOffer {
  readonly #label: () => string;
  readonly #undo: () => void;
  #shown: number | null = null;

  constructor(label: () => string, undo: () => void) {
    this.#label = label;
    this.#undo = undo;
  }

  show(text: string): void {
    this.#shown = showNotice({ text, action: { label: this.#label(), run: this.#undo } });
  }

  withdraw(): void {
    if (this.#shown !== null) dismissNotice(this.#shown);
    this.#shown = null;
  }
}
