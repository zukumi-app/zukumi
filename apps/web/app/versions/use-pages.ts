import type { Page } from '@zukumi/model/service';
import { computed, readonly, shallowRef, type ComputedRef, type Ref } from 'vue';

export interface Pages<Item> {
  /** `null` until the first page is there. */
  readonly items: Readonly<Ref<readonly Item[] | null>>;
  readonly hasMore: ComputedRef<boolean>;
  readonly problem: Readonly<Ref<unknown>>;
  /** Begins again, for example after something new has come in. */
  reload: () => Promise<void>;
  /** The same, without what was shown so far. */
  startOver: () => Promise<void>;
  loadMore: () => Promise<void>;
  /** Changes what is shown without asking the server. */
  change: (update: (items: readonly Item[]) => readonly Item[]) => void;
}

/** A list that arrives page by page. The key tells whether an entry is shown already. */
export function usePages<Item>(
  load: (cursor: string | null) => Promise<Page<Item>>,
  keyOf: (item: Item) => string | number,
): Pages<Item> {
  const items = shallowRef<readonly Item[] | null>(null);
  const next = shallowRef<string | null>(null);
  const problem = shallowRef<unknown>(null);

  let attempts = 0;
  /** The attempt that begins again at the top, while it is on its way. */
  let beginning: number | null = null;

  /** Only the last question counts, so that an earlier answer brings nothing back. */
  async function add(cursor: string | null, before: readonly Item[]): Promise<void> {
    attempts += 1;
    const attempt = attempts;
    beginning = cursor === null ? attempt : null;
    problem.value = null;
    try {
      const page = await load(cursor);
      if (attempt !== attempts) return;
      const known = new Set(before.map(keyOf));
      items.value = [...before, ...page.items.filter((item) => !known.has(keyOf(item)))];
      next.value = page.next;
    } catch (error) {
      if (attempt === attempts) problem.value = error;
    } finally {
      if (beginning === attempt) beginning = null;
    }
  }

  function startOver(): Promise<void> {
    items.value = null;
    next.value = null;
    return add(null, []);
  }

  return {
    items: computed(() => items.value),
    hasMore: computed(() => next.value !== null),
    problem: readonly(problem),
    reload: () => add(null, []),
    startOver,
    loadMore: async () => {
      // Its answer would take the place of the new beginning.
      if (beginning === null) await add(next.value, items.value ?? []);
    },
    change: (update) => {
      items.value = update(items.value ?? []);
    },
  };
}
