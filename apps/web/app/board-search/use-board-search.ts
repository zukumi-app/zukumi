import type { Engine } from '@zukumi/engine';
import type {
  BoardObject,
  DocumentView,
  SearchFilter,
  SearchHit,
  SearchQuery,
} from '@zukumi/model';
import {
  computed,
  onScopeDispose,
  shallowRef,
  watch,
  type ComputedRef,
  type ShallowRef,
} from 'vue';
import { loadEngineParts } from '../board/engine-parts';
import { untilLoaded, type AskAgain } from '../loading/retry';

export interface SearchBoard {
  readonly engine: Pick<Engine, 'highlight' | 'readingOrder' | 'select' | 'focus'> & {
    readonly camera: Pick<Engine['camera'], 'showHit'>;
  };
  readonly session: { readonly view: DocumentView } | null;
}

export interface SearchSurroundings {
  board(): SearchBoard | null;
  /** Changes with the document. */
  revision(): unknown;
  /** The code for it could not be loaded. */
  readonly askAgain: AskAgain;
  /** What was asked last time. */
  readonly last?: SearchQuery | null;
}

/** Together, because what the board cannot show yet would not be found either. */
async function loadTools() {
  const [tools] = await Promise.all([import('./search-tools'), loadEngineParts()]);
  return tools;
}
type Tools = Awaited<ReturnType<typeof loadTools>>;

/** Searching a large board takes longer than a keystroke may. */
const pause = 100;
const noHits: readonly SearchHit[] = [];
const emptyQuery: SearchQuery = { text: '', kinds: [], colors: [], labels: [] };

/** Finds texts and objects on the open board, frames them and leads from one to the next. */
export function useBoardSearch({ board, revision, askAgain, last = null }: SearchSurroundings): {
  isOpen: Readonly<ShallowRef<boolean>>;
  query: Readonly<ShallowRef<SearchQuery>>;
  hits: Readonly<ShallowRef<readonly SearchHit[]>>;
  /** Index of the hit in view, -1 without any. */
  current: Readonly<ShallowRef<number>>;
  /** What the objects on the board can be filtered by. */
  choices: ComputedRef<SearchFilter>;
  open: () => void;
  change: (part: Partial<SearchQuery>) => void;
  /** Goes on to another hit, after the last one back to the first. */
  step: (by: 1 | -1) => void;
  /** Searches at once, because the texts may have changed. Leads to the hit with the given index. */
  refresh: (next?: number) => void;
  selectAll: () => void;
  /** Leaves the hit in view selected, because finding it was the point. */
  close: () => void;
  /** Makes way for something else, which decides about selection and focus itself. */
  end: () => void;
} {
  const isOpen = shallowRef(false);
  const query = shallowRef(last ?? emptyQuery);
  const hits = shallowRef(noHits);
  const current = shallowRef(-1);
  const tools = shallowRef<Tools | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Only what the person does moves the view, not what others change. */
  let isAsked = false;

  function objects(): BoardObject[] {
    const view = board()?.session?.view;
    return view === undefined ? [] : [...view.ids()].flatMap((id) => view.get(id) ?? []);
  }

  const load = untilLoaded(loadTools, askAgain);

  async function prepare(): Promise<void> {
    tools.value = await load();
    searchSoon();
  }

  function searchSoon(): void {
    timer ??= setTimeout(search, pause);
  }

  function search(): void {
    timer = undefined;
    const engine = board()?.engine;
    if (engine === undefined || tools.value === null) return;
    const { searchObjects } = tools.value;
    const before = hits.value[current.value];
    const found = Map.groupBy(searchObjects(objects(), query.value), ({ object }) => object);
    hits.value =
      found.size === 0 ? noHits : engine.readingOrder().flatMap((id) => found.get(id) ?? []);
    const same = before === undefined ? -1 : hits.value.findIndex((hit) => isSameHit(hit, before));
    // Without the hit in view the one that has taken its place is the next.
    const next = isAsked ? 0 : Math.max(0, current.value);
    current.value = Math.min(same === -1 ? next : same, hits.value.length - 1);
    show(isAsked);
    isAsked = false;
  }

  function show(moves: boolean): void {
    const engine = board()?.engine;
    const hit = hits.value[current.value];
    engine?.highlight(hits.value, current.value);
    if (moves && hit !== undefined) engine?.camera.showHit(hit);
  }

  function stop(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  function end(): void {
    if (!isOpen.value) return;
    stop();
    isOpen.value = false;
    hits.value = noHits;
    current.value = -1;
    board()?.engine.highlight(noHits, -1);
  }

  function endWith(selected: readonly SearchHit[]): void {
    const engine = board()?.engine;
    end();
    if (selected.length > 0) engine?.select([...new Set(selected.map(({ object }) => object))]);
    engine?.focus();
  }

  watch(revision, () => {
    if (isOpen.value) searchSoon();
  });
  onScopeDispose(stop);

  return {
    isOpen,
    query,
    hits,
    current,
    choices: computed(() => {
      revision();
      return isOpen.value ? (tools.value?.filterChoices(objects()) ?? emptyQuery) : emptyQuery;
    }),
    open: () => {
      if (isOpen.value) return;
      isOpen.value = true;
      if (tools.value === null) void prepare();
      else searchSoon();
    },
    change: (part) => {
      query.value = { ...query.value, ...part };
      isAsked = true;
      searchSoon();
    },
    step: (by) => {
      const isFirst = isAsked;
      if (timer !== undefined) {
        stop();
        search();
      }
      if (isFirst) return;
      const count = hits.value.length;
      if (count === 0) return;
      current.value = (current.value + by + count) % count;
      show(true);
    },
    refresh: (next) => {
      stop();
      search();
      if (next === undefined || hits.value.length === 0) return;
      current.value = next % hits.value.length;
      show(true);
    },
    selectAll: () => {
      endWith(hits.value);
    },
    close: () => {
      endWith(hits.value.slice(Math.max(0, current.value), current.value + 1));
    },
    end,
  };
}

function isSameHit(a: SearchHit, b: SearchHit): boolean {
  return (
    a.object === b.object &&
    a.place?.field === b.place?.field &&
    a.place?.paragraph === b.place?.paragraph &&
    a.place?.start === b.place?.start
  );
}
