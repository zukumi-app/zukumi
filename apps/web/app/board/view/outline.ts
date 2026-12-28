import type { Id } from '@zukumi/model';
import type { BoardCore } from './core';

export interface BoardOutlinePart {
  readonly outlinePanel: ShallowRef<{
    focus: () => void;
    write: (object: Id) => Promise<void>;
  } | null>;
}

/** The board as a list. */
export function useBoardOutline(core: BoardCore): BoardOutlinePart {
  // List

  const outlinePanel = shallowRef<{
    focus: () => void;
    write: (object: Id) => Promise<void>;
  } | null>(null);

  /** Without a canvas the list is all there is. */
  watch(
    () => core.state.engineState.value?.graphics === 'unavailable',
    (isMissing) => {
      if (isMissing) core.models.isOutlineOpen.value = true;
    },
  );

  return { outlinePanel };
}
