interface Entry {
  readonly isConnected: boolean;
  readonly querySelector: (selector: string) => unknown;
}

interface Page {
  readonly querySelectorAll: (selector: string) => Iterable<Entry>;
}

/** The part of an element this needs. */
export interface Place {
  readonly closest: (selector: string) => (Entry & Page) | null;
}

/** Not the places beside the list. */
const entry = 'li:not(nav li), article';

/**
 * For something in a list that is about to go, and the focus with it. The answer puts the focus on the
 * entry that follows, or else on the one before, and tells whether there was any. The page does not move.
 */
export function rememberPlace(at: Place | null): () => boolean {
  const own = at?.closest(entry) ?? null;
  const entries = [...(at?.closest('main')?.querySelectorAll(entry) ?? [])];
  const index = entries.findIndex((each) => each === own);
  const nearest =
    index === -1 ? [] : [...entries.slice(index), ...entries.slice(0, index).toReversed()];
  return () => {
    for (const near of nearest) {
      const target = near.isConnected ? near.querySelector('a, button, [role=checkbox]') : null;
      if (!(target instanceof HTMLElement)) continue;
      target.focus({ preventScroll: true });
      return true;
    }
    return false;
  };
}
