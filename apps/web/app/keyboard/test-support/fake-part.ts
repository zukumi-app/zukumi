import { vi } from 'vitest';

interface Look {
  readonly id?: string;
  readonly tabIndex?: number;
  readonly isVisible?: boolean;
  /** Controls within it. */
  readonly inside?: readonly FakePart[];
}

/** An area of the page or a control in one. */
export class FakePart {
  readonly focus = vi.fn();
  readonly id: string;
  readonly tabIndex: number;
  readonly checkVisibility: () => boolean;
  readonly querySelectorAll: () => readonly FakePart[];

  constructor({ id = '', tabIndex = 0, isVisible = true, inside = [] }: Look) {
    this.id = id;
    this.tabIndex = tabIndex;
    this.checkVisibility = () => isVisible;
    this.querySelectorAll = () => inside;
  }
}
