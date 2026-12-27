import type { Id, WithheldContents } from '@zukumi/model';
import { onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue';
import { loadWithheld } from './routes';

/** What is hidden from others and the person may see. Loaded again whenever `turn` counts up. */
export function useWithheld(
  board: Id,
  mayLook: () => boolean,
  turn: () => number,
  failed: (error: unknown) => void,
): { parts: Readonly<Ref<readonly WithheldContents[]>>; load: () => Promise<void> } {
  const parts = shallowRef<readonly WithheldContents[]>([]);
  let latest = 0;

  async function load(): Promise<void> {
    latest += 1;
    const own = latest;
    if (!mayLook()) {
      parts.value = [];
      return;
    }
    try {
      const loaded = await loadWithheld(board);
      if (own === latest) parts.value = loaded.parts;
    } catch (error) {
      // What was there stays. The next change asks again.
      if (own === latest) failed(error);
    }
  }

  watch([mayLook, turn], load, { immediate: true });
  onScopeDispose(() => {
    latest += 1;
  });
  return { parts: readonly(parts) as Readonly<Ref<readonly WithheldContents[]>>, load };
}
