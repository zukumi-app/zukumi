import type { SearchResults } from '@zukumi/model/service';
import { computed, shallowRef, type Ref, type ShallowRef } from 'vue';
import { searchEverywhere } from './routes';

/** The server allows a limited number of searches, so typing has to rest first. */
const restMs = 400;

export interface SearchState {
  /** `null` until something has been searched. */
  readonly results: Readonly<Ref<SearchResults | null>>;
  /** What the results belong to. */
  readonly searched: Readonly<Ref<string>>;
  /** From the first character on, also while typing has to rest. */
  readonly isLoading: Readonly<Ref<boolean>>;
  readonly problem: Readonly<Ref<unknown>>;
  /** Waits until typing rests. */
  readonly type: (text: string) => void;
  /** Searches at once. */
  readonly search: (text: string) => Promise<void>;
  readonly loadMore: () => Promise<void>;
  readonly stop: () => void;
}

/** What has been found, always for the latest text only. */
interface Found {
  readonly results: ShallowRef<SearchResults | null>;
  readonly searched: ShallowRef<string>;
  readonly isLoading: ShallowRef<boolean>;
  readonly problem: ShallowRef<unknown>;
  readonly load: (text: string, before: SearchResults | null) => Promise<void>;
  readonly cancel: () => void;
}

function useFound(): Found {
  const results = shallowRef<SearchResults | null>(null);
  const searched = shallowRef('');
  const isLoading = shallowRef(false);
  const problem = shallowRef<unknown>(null);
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

  function cancel(): void {
    latest += 1;
    isLoading.value = false;
  }

  return { results, searched, isLoading, problem, load, cancel };
}

export function useSearch(): SearchState {
  const { results, searched, isLoading, problem, load, cancel } = useFound();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    clearTimeout(timer);
    cancel();
  }

  async function search(text: string): Promise<void> {
    stop();
    const wanted = text.trim();
    if (wanted !== '') {
      await load(wanted, null);
      return;
    }
    results.value = null;
    searched.value = '';
    problem.value = null;
  }

  return {
    results: computed(() => results.value),
    searched: computed(() => searched.value),
    isLoading: computed(() => isLoading.value),
    problem: computed(() => problem.value),
    type: (text) => {
      stop();
      if (text.trim() === '') {
        void search(text);
        return;
      }
      isLoading.value = true;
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
