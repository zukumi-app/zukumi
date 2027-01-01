import { vi } from 'vitest';
import { FakeElement } from './fake-element';

export class FakeInput extends FakeElement {
  /** What presses the button of its form. */
  readonly send = vi.fn<() => void>();
  readonly form = { querySelector: (): { click: () => void } => ({ click: this.send }) };

  constructor() {
    super(true);
  }
}
