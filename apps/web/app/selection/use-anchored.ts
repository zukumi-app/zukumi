import { holdersOfUnchangeable, type BoardObject, type DocumentView, type Id } from '@zukumi/model';
import { computed, type ComputedRef } from 'vue';

/**
 * What keeps its place because of something it holds. Found once per state of the board, because
 * with everything selected thousands of objects ask for it.
 */
export function useAnchored(
  view: ComputedRef<DocumentView | null>,
  mayProtect: ComputedRef<boolean>,
): {
  /** Whether it holds something the person may not change. */
  isAnchored: (object: BoardObject) => boolean;
  /** Whether it holds hidden contents, for which even full access does not help. */
  holdsHidden: (object: BoardObject) => boolean;
} {
  const holdersFor = (may: boolean): ReadonlySet<Id> =>
    view.value === null ? new Set() : holdersOfUnchangeable(view.value, may);
  const anchored = computed(() => holdersFor(mayProtect.value));
  const holdingHidden = computed(() => holdersFor(true));

  return {
    isAnchored: ({ id }) => anchored.value.has(id),
    holdsHidden: ({ id }) => holdingHidden.value.has(id),
  };
}
