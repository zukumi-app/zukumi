import { isInRound, type BoardObject, type SearchQuery } from '@zukumi/model';
import { engineLabels } from '../labels';
import type { BoardCore } from './core';

export interface BoardSearchPart {
  readonly boardSearch: ShallowRef<{ focus: () => void; close: () => void } | null>;
  readonly wouldBeRefused: (object: BoardObject) => boolean;
  readonly roundRect: ComputedRef<{ x: number; y: number; width: number; height: number } | null>;
  readonly lastQuery: ShallowRef<SearchQuery | null>;
  readonly mayReplace: ComputedRef<boolean>;
  readonly describeFound: (object: BoardObject) => string;
}

/** What the search may change. */
export function useBoardSearch(core: BoardCore): BoardSearchPart {
  const { props } = core;
  // Search

  const boardSearch = shallowRef<{ focus: () => void; close: () => void } | null>(null);
  const lastQuery = shallowRef<SearchQuery | null>(null);

  /** Paused during a round, because nothing can be secured beforehand while notes are hidden. */
  /** Keeps a version before, which the administration may not do for a reason. */
  const mayReplace = computed(
    () => core.phase.mayEdit.value && props.round === null && !props.board.isVisit,
  );

  function describeFound(object: BoardObject): string {
    return engineLabels(core.tellers.text, {
      ...core.labels.describing,
      authorOf: () => null,
    }).describe(object);
  }

  /** Where the round takes place, `null` also for the whole board. */
  const roundRect = computed(() => {
    const area = props.round?.round.area;
    return area === undefined || area.type === 'board' ? null : area.rect;
  });

  /** What is open there stays as it is until everybody sees the notes of the round. */
  function isInCurrentRound(object: BoardObject): boolean {
    const view = core.desk?.session?.view;
    if (props.round === null || view === undefined) return false;
    const { area } = props.round.round;
    if (area.type === 'board') return false;
    const frame = area.type === 'frame' ? area.frame : null;
    return (
      object.id === frame || isInRound({ rect: area.rect, frame }, object, (id) => view.get(id))
    );
  }

  /** Whether the server would refuse a change of the object. */
  function wouldBeRefused(object: BoardObject): boolean {
    return (object.props.protected && !core.habits.mayProtect.value) || isInCurrentRound(object);
  }

  return { boardSearch, wouldBeRefused, roundRect, lastQuery, mayReplace, describeFound };
}

export interface BoardSearchPanelPart {
  readonly closeSearch: () => void;
  readonly openSearch: () => void;
  readonly toggleSearch: () => void;
}

interface SearchPanelSurroundings {
  readonly models: Pick<BoardCore['models'], 'isSearchOpen'>;
  readonly writing: { readonly writing: Pick<BoardCore['writing']['writing'], 'end'> };
  readonly inserting: {
    readonly inserting: Pick<BoardCore['inserting']['inserting'], 'list' | 'closeList'>;
  };
  readonly arranging: {
    readonly arranging: Pick<BoardCore['arranging']['arranging'], 'mode' | 'close'>;
  };
  readonly offers: Pick<BoardCore['offers'], 'leaveOffers'>;
  readonly search: Pick<BoardCore['search'], 'boardSearch'>;
}

/** Opens and closes the search. */
export function useBoardSearchPanel(core: SearchPanelSurroundings): BoardSearchPanelPart {
  const { isSearchOpen } = core.models;

  function openSearch(): void {
    core.writing.writing.end();
    core.inserting.inserting.closeList();
    core.arranging.arranging.close();
    core.offers.leaveOffers();
    isSearchOpen.value = true;
    // Hidden behind the offers it cannot take the focus before it is shown again.
    void nextTick(() => core.search.boardSearch.value?.focus());
  }

  function closeSearch(): void {
    if (core.search.boardSearch.value === null) isSearchOpen.value = false;
    else core.search.boardSearch.value.close();
  }

  function toggleSearch(): void {
    if (isSearchOpen.value) closeSearch();
    else openSearch();
  }

  // Only one panel is open at a time.
  watch(
    () =>
      core.inserting.inserting.list.value !== null || core.arranging.arranging.mode.value !== null,
    (isTaken) => {
      if (isTaken) isSearchOpen.value = false;
    },
  );

  return { closeSearch, openSearch, toggleSearch };
}
