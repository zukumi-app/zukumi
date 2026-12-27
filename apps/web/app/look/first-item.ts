import { onBeforeUnmount } from 'vue';

/**
 * Whoever opens a menu with the keyboard goes on from its first item. The library only knows about
 * keys that came after its first menu was there. For the component of a menu that opens with it.
 */
export function useFirstItem(): void {
  const listening = new AbortController();
  document.addEventListener(
    'focusin',
    ({ target }) => {
      if (!(target instanceof HTMLElement) || !target.matches('[role=menu]')) return;
      listening.abort();
      // The browser shows the focus only after a key.
      if (!target.matches(':focus-visible')) return;
      queueMicrotask(() => {
        target.querySelector<HTMLElement>('[role^=menuitem]:not([data-disabled])')?.focus();
      });
    },
    { signal: listening.signal },
  );
  onBeforeUnmount(() => {
    listening.abort();
  });
}
