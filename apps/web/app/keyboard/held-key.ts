/** A key that means something as long as it is down, like the space bar for the hand. */
export class HeldKey {
  readonly #hold: (on: boolean) => void;
  #code: string | null = null;

  constructor(hold: (on: boolean) => void) {
    this.#hold = hold;
  }

  press(code: string): void {
    // A held key repeats.
    if (this.#code === code) return;
    this.#code = code;
    this.#hold(true);
  }

  release(code: string): void {
    if (this.#code === code) this.cancel();
  }

  /** Also when the window loses the keyboard, because then nobody tells that the key is let go. */
  cancel(): void {
    if (this.#code === null) return;
    this.#code = null;
    this.#hold(false);
  }
}
