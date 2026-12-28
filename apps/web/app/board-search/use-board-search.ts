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
  board: () => SearchBoard | null;
  /** Changes with the document. */
  revision: () => unknown;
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

export interface BoardSearching {
  readonly isOpen: Readonly<ShallowRef<boolean>>;
  readonly query: Readonly<ShallowRef<SearchQuery>>;
  readonly hits: Readonly<ShallowRef<readonly SearchHit[]>>;
  /** Index of the hit in view, -1 without any. */
  readonly current: Readonly<ShallowRef<number>>;
  /** What the objects on the board can be filtered by. */
  readonly choices: ComputedRef<SearchFilter>;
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
}

/** What has been found, and which of it is in view. */
class Finding {
  readonly query: ShallowRef<SearchQuery>;
  readonly hits = shallowRef(noHits);
  readonly current = shallowRef(-1);
  readonly tools = shallowRef<Tools | null>(null);
  /** Only what the person does moves the view, not what others change. */
  isAsked = false;
  readonly #board: SearchSurroundings['board'];
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor({ board, last = null }: SearchSurroundings) {
    this.#board = board;
    this.query = shallowRef(last ?? emptyQuery);
  }

  objects(): BoardObject[] {
    const view = this.#board()?.session?.view;
    return view === undefined ? [] : [...view.ids()].flatMap((id) => view.get(id) ?? []);
  }

  soon(): void {
    this.#timer ??= setTimeout(() => {
      this.now();
    }, pause);
  }

  now(): void {
    this.#timer = undefined;
    const engine = this.#board()?.engine;
    const { hits, current, tools } = this;
    if (engine === undefined || tools.value === null) return;
    const { searchObjects } = tools.value;
    const before = hits.value[current.value];
    const found = Map.groupBy(
      searchObjects(this.objects(), this.query.value),
      ({ object }) => object,
    );
    hits.value =
      found.size === 0 ? noHits : engine.readingOrder().flatMap((id) => found.get(id) ?? []);
    const same = before === undefined ? -1 : hits.value.findIndex((hit) => isSameHit(hit, before));
    // Without the hit in view the one that has taken its place is the next.
    const next = this.isAsked ? 0 : Math.max(0, current.value);
    current.value = Math.min(same === -1 ? next : same, hits.value.length - 1);
    this.show(this.isAsked);
    this.isAsked = false;
  }

  /** Does at once what was about to happen. */
  hurry(): void {
    if (this.#timer === undefined) return;
    this.stop();
    this.now();
  }

  show(moves: boolean): void {
    const engine = this.#board()?.engine;
    const hit = this.hits.value[this.current.value];
    engine?.highlight(this.hits.value, this.current.value);
    if (moves && hit !== undefined) engine?.camera.showHit(hit);
  }

  stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  clear(): void {
    this.hits.value = noHits;
    this.current.value = -1;
    this.#board()?.engine.highlight(noHits, -1);
  }
}

/** Finds texts and objects on the open board, frames them and leads from one to the next. */
export function useBoardSearch(surroundings: SearchSurroundings): BoardSearching {
  const { revision, askAgain } = surroundings;
  const finding = new Finding(surroundings);
  const { query, hits, current, tools } = finding;
  const isOpen = shallowRef(false);
  const load = untilLoaded(loadTools, askAgain);

  async function prepare(): Promise<void> {
    tools.value = await load();
    finding.soon();
  }

  watch(revision, () => {
    if (isOpen.value) finding.soon();
  });
  onScopeDispose(() => {
    finding.stop();
  });

  return {
    isOpen,
    query,
    hits,
    current,
    choices: computed(() => {
      revision();
      return isOpen.value
        ? (tools.value?.filterChoices(finding.objects()) ?? emptyQuery)
        : emptyQuery;
    }),
    open: () => {
      if (isOpen.value) return;
      isOpen.value = true;
      if (tools.value === null) void prepare();
      else finding.soon();
    },
    ...waysThrough(finding),
    ...waysOut(finding, isOpen, surroundings.board),
  };
}

function waysThrough(finding: Finding): Pick<BoardSearching, 'change' | 'step' | 'refresh'> {
  const { query, hits, current } = finding;
  return {
    change: (part) => {
      query.value = { ...query.value, ...part };
      finding.isAsked = true;
      finding.soon();
    },
    step: (by) => {
      const isFirst = finding.isAsked;
      finding.hurry();
      if (isFirst) return;
      const count = hits.value.length;
      if (count === 0) return;
      current.value = (current.value + by + count) % count;
      finding.show(true);
    },
    refresh: (next) => {
      finding.stop();
      finding.now();
      if (next === undefined || hits.value.length === 0) return;
      current.value = next % hits.value.length;
      finding.show(true);
    },
  };
}

function waysOut(
  finding: Finding,
  isOpen: ShallowRef<boolean>,
  board: SearchSurroundings['board'],
): Pick<BoardSearching, 'selectAll' | 'close' | 'end'> {
  const { hits, current } = finding;

  function end(): void {
    if (!isOpen.value) return;
    finding.stop();
    isOpen.value = false;
    finding.clear();
  }

  function endWith(selected: readonly SearchHit[]): void {
    const engine = board()?.engine;
    end();
    if (selected.length > 0) engine?.select([...new Set(selected.map(({ object }) => object))]);
    engine?.focus();
  }

  return {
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
