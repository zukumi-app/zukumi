/** What came after the text, in its order. */
export type HeldInput =
  /** Whatever only the full field understands. */
  | { readonly type: 'key'; readonly event: KeyboardEvent }
  | { readonly type: 'text'; readonly text: string };

/** A second plain field for everything that has no place in the first one. */
export class LaterField {
  readonly element = document.createElement('textarea');
  readonly #parent: HTMLElement;
  readonly #held: HeldInput[] = [];

  constructor(parent: HTMLElement) {
    this.#parent = parent;
    this.element.className = 'sr-only';
  }

  /** What stands in the field goes before whatever comes next. */
  get held(): HeldInput[] {
    const { value } = this.element;
    return value === '' ? [...this.#held] : [...this.#held, { type: 'text', text: value }];
  }

  hold(input: HeldInput): void {
    this.#held.splice(0, this.#held.length, ...this.held, input);
    this.element.value = '';
    if (!this.element.isConnected) this.#parent.append(this.element);
    this.element.focus({ preventScroll: true });
  }
}
