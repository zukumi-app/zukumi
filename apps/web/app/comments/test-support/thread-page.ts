import { vi } from 'vitest';

interface ShownNotice {
  text: string;
  action?: { label: string; run: () => void };
}

/** Takes the place of a module, so nothing else may be imported here. */
export const showNotice = vi.fn<(notice: ShownNotice) => number>();
