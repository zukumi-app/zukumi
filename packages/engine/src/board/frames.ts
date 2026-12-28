/** Asks the browser for the next picture, once however many ask. It never comes before they are done. */
export class Frames {
  readonly #signal: AbortSignal;
  readonly #draw: (time: number) => void;
  #frame = 0;

  constructor(signal: AbortSignal, draw: (time: number) => void) {
    this.#signal = signal;
    this.#draw = draw;
    signal.addEventListener('abort', () => {
      cancelAnimationFrame(this.#frame);
    });
  }

  request(): void {
    if (this.#frame !== 0 || this.#signal.aborted) return;
    this.#frame = requestAnimationFrame((time) => {
      this.#frame = 0;
      this.#draw(time);
    });
  }
}
