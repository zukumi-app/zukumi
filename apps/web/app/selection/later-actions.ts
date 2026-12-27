import { computed, onScopeDispose, watch, type ComputedRef } from 'vue';
import { loadEngineParts } from '../board/engine-parts';
import { takesClipboard } from '../keyboard/areas';
import { useLaterCode } from '../loading/later-code';
import type { ObjectAction } from './object-action';
import type { ActionSurroundings, ObjectActions } from './use-object-actions';

const none: ReadonlySet<ObjectAction> = new Set();
const early = { capture: true } as const;

/**
 * What a person can do with the selected objects. The code for it loads as soon as the board is
 * there. What somebody copies or pastes before that is done afterwards.
 */
export function useLaterActions(surroundings: ActionSurroundings): {
  offered: ComputedRef<ReadonlySet<ObjectAction>>;
  idle: ComputedRef<ReadonlySet<ObjectAction>>;
  act: (action: ObjectAction) => void;
  duplicate: (...values: Parameters<ObjectActions['duplicate']>) => void;
  /** Resolves once they are there. */
  there: Promise<void>;
} {
  const { host, engineState, selected } = surroundings;
  const { code, whenThere, start } = useLaterCode(async () => {
    const [{ useObjectActions }] = await Promise.all([
      import('./use-object-actions'),
      loadEngineParts(),
    ]);
    return () => useObjectActions(surroundings);
  });
  watch(engineState, () => void start(), { once: true });

  function act(action: ObjectAction): void {
    whenThere((actions) => {
      actions.act(action);
    });
  }

  function hold(event: ClipboardEvent): void {
    const { type, clipboardData } = event;
    const isForBoard = host.value !== null && takesClipboard(type, host.value);
    if (!isForBoard || clipboardData === null) return;
    if (type === 'copy' || type === 'cut') {
      if (selected.value.length === 0) return;
      act(type);
    } else {
      const again = copyOf(clipboardData);
      whenThere(() => {
        const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        // Firefox drops data that is given to the constructor.
        Object.defineProperty(paste, 'clipboardData', { value: again });
        document.activeElement?.dispatchEvent(paste);
      });
    }
    event.preventDefault();
    event.stopPropagation();
  }

  const types = ['copy', 'cut', 'paste'] as const;
  const stop = (): void => {
    for (const type of types) document.removeEventListener(type, hold, early);
  };
  for (const type of types) document.addEventListener(type, hold, early);
  onScopeDispose(stop);
  const there = new Promise<void>((resolve) => {
    whenThere(() => {
      stop();
      resolve();
    });
  });

  return {
    offered: computed(() => code.value?.offered.value ?? none),
    idle: computed(() => code.value?.idle.value ?? none),
    act,
    duplicate: (...values) => {
      whenThere((actions) => void actions.duplicate(...values));
    },
    there,
  };
}

/** The browser empties the original as soon as the event is over. */
function copyOf(data: DataTransfer): DataTransfer {
  const copy = new DataTransfer();
  for (const type of data.types) if (type !== 'Files') copy.setData(type, data.getData(type));
  for (const each of data.files) copy.items.add(each);
  return copy;
}
