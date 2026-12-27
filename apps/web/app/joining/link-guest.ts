import { computed } from 'vue';
import { currentMe } from '../session/session';

/** Guests without an account have one board, no overview and no sign-in to return through. */
export const isLinkGuest = computed(() => currentMe.value?.role === 'link_guest');

/** Where a guest has to go instead. `null` for everybody else and on their own board. */
export function wayBackToBoard(path: string): string | null {
  const board = currentMe.value?.board ?? null;
  if (board === null) return null;
  const own = `/boards/${board}`;
  return path === own ? null : own;
}
