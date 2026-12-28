import type { Rect } from '@zukumi/model';

/** Stands in for what is clicked or focused. Only the canvas holds itself. */
export class FakeElement {
  readonly #fits: readonly string[];
  constructor(...fits: string[]) {
    this.#fits = fits;
  }
  closest(selector: string): FakeElement | null {
    return this.#fits.some((name) => selector.includes(name)) ? this : null;
  }
  contains(other: unknown): boolean {
    return other === this;
  }
  getBoundingClientRect(): Rect {
    return { x: 0, y: 0, width: 800, height: 600 };
  }
}
