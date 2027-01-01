import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import type { Holder } from '../keyboard/areas';

/**
 * Knows whether the focus got lost within a card that lies over the board, for example together with
 * a field that closed or a button that got locked. Keys would then change the board below.
 */
export class FocusTrail {
  readonly #card: () => Holder | null;
  #isInCard = true;

  constructor(card: () => Holder | null) {
    this.#card = card;
  }

  /** The person has gone to this place, with the pointer or the keyboard. */
  goTo(target: unknown): void {
    if (!(target instanceof Element)) return;
    // The menu of a comment lies outside of its card.
    if (target.closest('[role="menu"]') !== null) return;
    this.#isInCard = this.#card()?.contains(target) === true;
  }

  hasLost(focused: unknown): boolean {
    return this.#isInCard && (focused === null || focused === document.body);
  }
}

/** Takes the next key back into the card if the focus got lost there. */
export function useLostFocus(card: Readonly<Ref<HTMLElement | null>>, close: () => void): void {
  const trail = new FocusTrail(() => card.value);
  const follow = ({ target }: Event): void => {
    trail.goTo(target);
  };
  function onKeydown(event: KeyboardEvent): void {
    if (!trail.hasLost(document.activeElement)) return;
    event.stopPropagation();
    if (event.key === 'Escape') close();
    // Tab goes on from here.
    else card.value?.focus({ preventScroll: true });
  }

  const early = { capture: true } as const;
  onMounted(() => {
    document.addEventListener('focusin', follow, early);
    document.addEventListener('pointerdown', follow, early);
    document.addEventListener('keydown', onKeydown, early);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('focusin', follow, early);
    document.removeEventListener('pointerdown', follow, early);
    document.removeEventListener('keydown', onKeydown, early);
  });
}
