import { vi } from 'vitest';
import { FakeInputEvent } from '../../keyboard/test-support/fake-input-event';

/** What a field has been asked to write. */
export const insertText = vi.fn();

/** What the open page knows about its focus. */
interface Focus extends EventTarget {
  readonly body: FakeElement;
  activeElement: FakeElement;
}
export const focusedOn: { page: Focus | null } = { page: null };

export class FakeElement extends EventTarget {
  #value = '';
  className = '';
  isConnected = false;
  selectionStart = 0;
  selectionEnd = 0;
  selectionDirection = 'none';
  readonly setSelectionRange = vi.fn();
  readonly isEditable: boolean;
  readonly isInDialog: boolean;

  get value(): string {
    return this.#value;
  }

  /** The caret goes behind it, as in a browser. */
  set value(value: string) {
    this.#value = value;
    this.moveCaret(value.length);
  }

  moveCaret(start: number, end = start): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  constructor(isEditable = false, isInDialog = false) {
    super();
    this.isEditable = isEditable;
    this.isInDialog = isInDialog;
    this.addEventListener('beforeinput', (event) => {
      if (!isEditable || !(event instanceof FakeInputEvent)) return;
      event.preventDefault();
      insertText(event.data);
    });
  }

  closest(): this | null {
    return this.isInDialog ? this : null;
  }

  setAttribute(): void {
    // Nobody reads the label here.
  }

  matches(): boolean {
    return this.isEditable;
  }

  focus(): void {
    const { page } = focusedOn;
    if (page === null) return;
    page.activeElement = this;
    page.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: this }));
  }

  remove(): void {
    this.isConnected = false;
    const { page } = focusedOn;
    if (page?.activeElement === this) page.activeElement = page.body;
  }
}
