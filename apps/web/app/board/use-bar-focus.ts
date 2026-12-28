import { nextTick, onBeforeUnmount, onMounted } from 'vue';
import { dialogs } from '../keyboard/areas';

/**
 * After a click on a bar the next key means the board again, for example the space bar the hand.
 * Whoever uses the keyboard or a screen reader stays in the bar, as does a click that opens something.
 */
export function useBarFocus(toBoard: () => void): {
  onClick: (event: { readonly detail: number; readonly target: unknown }) => Promise<void>;
  onFocusin: () => void;
} {
  /** Menus and dialogs give the focus back to the button they belong to. */
  let hasChosenByPointer = false;

  function onPointerdown({ target }: PointerEvent): void {
    hasChosenByPointer = target instanceof Element && target.closest(dialogs) !== null;
  }

  function onKeydown(): void {
    hasChosenByPointer = false;
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onPointerdown, true);
    document.addEventListener('keydown', onKeydown, true);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerdown, true);
    document.removeEventListener('keydown', onKeydown, true);
  });

  return {
    onClick: async ({ detail, target }) => {
      const button = target instanceof Element ? target.closest('button') : null;
      // Keys and screen readers click without a pointer.
      if (detail === 0 || button === null) return;
      await nextTick();
      const { activeElement, body } = document;
      const isTaken = activeElement !== null && activeElement !== body && activeElement !== button;
      if (!isTaken && button.getAttribute('aria-expanded') !== 'true') toBoard();
    },
    onFocusin: () => {
      if (!hasChosenByPointer) return;
      hasChosenByPointer = false;
      toBoard();
    },
  };
}
