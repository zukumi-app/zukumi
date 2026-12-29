import {
  isVeiled,
  type BoardObject,
  type DocumentView,
  type Id,
  type Unreadable,
} from '@zukumi/model';
import { computed, shallowRef, watch, type ShallowRef } from 'vue';

interface Contents extends Unreadable {
  readonly objects: readonly BoardObject[];
}

export interface LoadedContents {
  /** Null until they are there. */
  readonly contents: Readonly<ShallowRef<Contents | null>>;
  readonly problem: ShallowRef<unknown>;
  readonly load: () => Promise<void>;
}

function isOpen(view: DocumentView, id: Id): boolean {
  const object = view.get(id);
  return object !== undefined && !isVeiled(object);
}

/**
 * What an earlier state holds, asked for again as soon as something in it is gone from the board or
 * hides its contents. Not everybody is told that something was hidden.
 */
export function useVersionContents(
  ask: () => Promise<Contents>,
  /** The board as it is now. */
  view: () => DocumentView | null,
): LoadedContents {
  const contents = shallowRef<Contents | null>(null);
  const problem = shallowRef<unknown>(null);
  /** Those of it that stood open on the board when it was asked for. */
  const seen = shallowRef<readonly Id[]>([]);
  const hasLost = computed(() => {
    const now = view();
    return now !== null && seen.value.some((id) => !isOpen(now, id));
  });
  let attempts = 0;

  async function load(): Promise<void> {
    attempts += 1;
    const attempt = attempts;
    contents.value = null;
    problem.value = null;
    seen.value = [];
    const now = view();
    const before = new Set(now === null ? [] : [...now.ids()].filter((id) => isOpen(now, id)));
    try {
      const loaded = await ask();
      if (attempt !== attempts) return;
      contents.value = loaded;
      seen.value = loaded.objects.map(({ id }) => id).filter((id) => before.has(id));
    } catch (error) {
      if (attempt === attempts) problem.value = error;
    }
  }

  watch(hasLost, (isLost) => {
    if (isLost) void load();
  });
  void load();
  return { contents, problem, load };
}
