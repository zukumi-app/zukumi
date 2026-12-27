import type { SearchResults } from '@zukumi/model';
import { readonly, shallowRef, type Ref } from 'vue';
import { searchEverywhere } from './routes';

/** The server allows a limited number of searches, so typing has to rest first. */
const restMs = 400;

export interface SearchState {
  /** `null` until something has been searched. */
  readonly results: Readonly<Ref<SearchResults | null>>;
  /** What the results belong to. */
  readonly searched: Readonly<Ref<string>>;
  readonly isLoading: Readonly<Ref<boolean>>;
  readonly problem: Readonly<Ref<unknown>>;
  /** Waits until typing rests. */
  type(text: string): void;
  /** Searches at once. */
  search(text: string): Promise<void>;
  loadMore(): Promise<void>;
  stop(): void;
}

export function useSearch(): SearchState {
  const results = shallowRef<SearchResults | null>(null);
  const searched = shallowRef('');
  const isLoading = shallowRef(false);
  const problem = shallowRef<unknown>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  async function load(text: string, before: SearchResults | null): Promise<void> {
    latest += 1;
    const own = latest;
    isLoading.value = true;
    problem.value = null;
    try {
      const page = await searchEverywhere(text, before?.next ?? null);
      // Something else is being searched by now.
      if (own !== latest) return;
      searched.value = text;
      results.value =
        before === null
          ? page
          : { ...before, boards: [...before.boards, ...page.boards], next: page.next };
    } catch (error) {
      if (own === latest) problem.value = error;
    } finally {
      if (own === latest) isLoading.value = false;
    }
  }

  function stop(): void {
    clearTimeout(timer);
    latest += 1;
    isLoading.value = false;
  }

  async function search(text: string): Promise<void> {
    stop();
    const wanted = text.trim();
    if (wanted !== '') return load(wanted, null);
    results.value = null;
    searched.value = '';
    problem.value = null;
  }

  return {
    results: readonly(results) as Readonly<Ref<SearchResults | null>>,
    searched: readonly(searched),
    isLoading: readonly(isLoading),
    problem: readonly(problem),
    type: (text) => {
      stop();
      timer = setTimeout(() => void search(text), restMs);
    },
    search,
    loadMore: async () => {
      const before = results.value;
      if (isLoading.value || before === null || before.next === null) return;
      await load(searched.value, before);
    },
    stop,
  };
}
