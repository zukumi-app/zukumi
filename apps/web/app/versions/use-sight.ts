import { isVeiled, type DocumentView, type Id } from '@zukumi/model';
import { computed, shallowRef, watch } from 'vue';

export interface Sight {
  /**
   * To be called when asking the server, and its answer with what came back. Without any objects,
   * the answer may depend on everything that stood open.
   */
  readonly look: () => (objects?: readonly Id[]) => void;
}

function isOpen(view: DocumentView, id: Id): boolean {
  const object = view.get(id);
  return object !== undefined && !isVeiled(object);
}

/**
 * Notices when something that stood open on the board is gone from it or hides its contents since the
 * server was asked. Not everybody is told that something was hidden. An answer from before the board
 * was there cannot be compared, so it counts as a loss once the board is there.
 */
export function useSight(
  /** The board as it is now. */
  view: () => DocumentView | null,
  onLoss: () => void,
): Sight {
  const seen = shallowRef<readonly Id[]>([]);
  const isUnchecked = shallowRef(false);
  const hasLost = computed(() => {
    const now = view();
    return now !== null && (isUnchecked.value || seen.value.some((id) => !isOpen(now, id)));
  });
  let losses = 0;
  watch(hasLost, (isLost) => {
    if (!isLost) return;
    losses += 1;
    seen.value = [];
    isUnchecked.value = false;
    onLoss();
  });

  function look(): (objects?: readonly Id[]) => void {
    const known = losses;
    const now = view();
    const before = new Set(now === null ? [] : [...now.ids()].filter((id) => isOpen(now, id)));
    return (objects = [...before]) => {
      // Everything has been asked for again since.
      if (known !== losses) return;
      if (now === null) isUnchecked.value = true;
      seen.value = [...new Set([...seen.value, ...objects.filter((id) => before.has(id))])];
    };
  }

  return { look };
}
