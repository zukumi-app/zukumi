import { vi } from 'vitest';

interface ShownNotice {
  text: string;
  action?: { label: string; run: () => void };
}

/** Both take the place of modules, so nothing else may be imported here. */
export const showNotice = vi.fn<(notice: ShownNotice) => void>();
export const own = { showComments: true };
