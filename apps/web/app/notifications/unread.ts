import type { Id } from '@zukumi/model';
import { onScopeDispose, readonly, shallowRef, watch } from 'vue';
import { loadUnread } from './routes';

const pause = 60_000;

const count = shallowRef(0);
const isOpen = shallowRef(false);

/** How many notifications the person has not read yet. */
export const unreadNotifications = readonly(count);

/** The list lies above every page, so that a board stays open below it. */
export const areNotificationsOpen = readonly(isOpen);

/** An open board learns it at once, everything else asks. */
export function setUnread(unread: number): void {
  count.value = unread;
}

export function openNotifications(): void {
  isOpen.value = true;
}

export function closeNotifications(): void {
  isOpen.value = false;
}

/** Asks now, every minute and when the person comes back to the window. Answers how to stop. */
export function watchUnread(): () => void {
  let isWatching = true;
  async function look(): Promise<void> {
    if (document.visibilityState !== 'visible') return;
    // Not worth a message. The next look comes soon.
    const unread = await loadUnread().catch(() => null);
    if (isWatching && unread !== null) count.value = unread;
  }
  const ask = (): void => void look();
  ask();
  const timer = setInterval(ask, pause);
  document.addEventListener('visibilitychange', ask);
  return () => {
    isWatching = false;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', ask);
  };
}

/** Watches for whoever is signed in. Nothing of the person before may stay open or be counted. */
export function useUnread(person: () => Id | undefined): void {
  let stop: (() => void) | undefined;
  watch(
    person,
    (id) => {
      stop?.();
      closeNotifications();
      setUnread(0);
      stop = id === undefined ? undefined : watchUnread();
    },
    { immediate: true, flush: 'sync' },
  );
  onScopeDispose(() => stop?.());
}
