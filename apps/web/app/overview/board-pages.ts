import type { Id } from '@zukumi/model';
import type { BoardSummary, Page } from '@zukumi/model/service';
import { loadBoards, type WantedBoards } from '../api/routes';
import { currentMe } from '../session/session';
import { mostTiles } from './arrange';
import {
  joined,
  pagesIn,
  type BoardList,
  type Boards,
  type ChosenBoards,
  type ReadyChoice,
  type ReadyList,
} from './board-list';
import { isUsual, layoutFor, type BoardChoice } from './choice';
import type { HeldList, Reading } from './held-list';

/** All places if nothing is named. */
export interface BoardPlace {
  readonly team?: Id;
  readonly project?: Id;
}

/** Tells whether something newer has begun since. */
type IsCurrent = () => boolean;

interface Turns {
  readonly begin: () => IsCurrent;
  readonly current: () => IsCurrent;
}

function countTurns(): Turns {
  let latest = 0;
  const current = (): IsCurrent => {
    const own = latest;
    return () => own === latest;
  };
  return {
    current,
    begin: () => {
      latest += 1;
      return current();
    },
  };
}

/** Goes on behind the first page if that is already known. */
async function readChosen(
  wanted: WantedBoards,
  pages: number,
  known: ReadyChoice | null = null,
): Promise<ReadyChoice> {
  let chosen = known ?? chosenFrom(await loadBoards(wanted, null));
  for (let page = 1; page < pages && chosen.next !== null; page += 1) {
    const { items, next } = await loadBoards(wanted, chosen.next);
    chosen = { ...chosen, boards: joined(chosen.boards, items), next };
  }
  return chosen;
}

function chosenFrom({ items: boards, next }: Page<BoardSummary>): ReadyChoice {
  return { state: 'ready', boards, next };
}

/** Rows do not show who is on a board, and asking for many boards is work for the server. */
function peopleIn({ isVast }: Pick<ReadyList, 'isVast'>): { people?: 'none' } {
  const wanted = currentMe.value?.preferences.overviewLayout ?? 'automatic';
  return layoutFor(wanted, isVast) === 'list' ? { people: 'none' } : {};
}

/** Enough of them to know whether there are any, which the first page often tells already. */
async function favoritesOf(
  place: BoardPlace,
  { items, next }: Page<BoardSummary>,
  { choice, chosen }: { choice: BoardChoice; chosen: Promise<ReadyChoice> },
): Promise<Boards> {
  const known = items.filter(({ isFavorite }) => isFavorite);
  if (known.length > 0 || next === null) return known;
  // Already on their way. Whoever shows them reports a failure.
  if (choice.show === 'favorites' && choice.text === '') {
    return chosen.then(
      ({ boards }) => boards,
      () => [],
    );
  }
  const others = await loadBoards(
    { ...place, show: 'favorites', sort: 'visited', people: 'none' },
    null,
  );
  return others.items;
}

interface ChosenPages {
  readonly turns: Turns;
  readonly loadChosen: () => Promise<void>;
  readonly loadMore: () => Promise<void>;
}

/** The chosen boards, `null` unless they are on the page. */
function chosenIn(list: BoardList): ReadyChoice | null {
  return list.state === 'ready' && list.chosen.state === 'ready' ? list.chosen : null;
}

/** Whether there are too many tiles is decided once, so that the look stays while the page is open. */
function isVastIn(list: BoardList, { items, next }: Page<BoardSummary>): boolean {
  return list.state === 'ready' ? list.isVast : items.length > mostTiles || next !== null;
}

/** The part of a list that the person can choose. */
function chosenPages(
  { list, show, startReading }: HeldList,
  wanted: () => BoardPlace & BoardChoice,
): ChosenPages {
  const turns = countTurns();

  async function loadChosen(): Promise<void> {
    if (list.value.state !== 'ready') return;
    const isCurrent = turns.begin();
    // What is there belongs to the choice before, and so does its position.
    show({ chosen: { state: 'loading' } });
    const reading = startReading();
    try {
      const choice = wanted();
      // These are also the ones visited last, and the first of them shows who is there.
      const isAll = isUsual(choice);
      const chosen = await readChosen({ ...choice, ...(isAll ? {} : peopleIn(list.value)) }, 1);
      const visited = isAll && { visited: chosen.boards, hasMore: chosen.next !== null };
      if (isCurrent()) show({ chosen, ...visited }, reading);
    } catch (error) {
      if (isCurrent()) show({ chosen: { state: 'failed', error } });
    }
  }

  return {
    turns,
    loadChosen,
    loadMore: async () => {
      const { next = null, isGrowing } = chosenIn(list.value) ?? {};
      if (list.value.state !== 'ready' || next === null || isGrowing === true) return;
      const isCurrent = turns.current();
      const reading = startReading();
      const page = await loadBoards({ ...wanted(), ...peopleIn(list.value) }, next);
      const now = chosenIn(list.value);
      if (!isCurrent() || now === null) return;
      // Pressed twice, the same page arrives twice.
      if (now.next !== next) return;
      const boards = joined(now.boards, page.items);
      show({ chosen: { ...now, boards, next: page.next } }, reading);
    },
  };
}

export interface BoardPages extends Omit<ChosenPages, 'turns'> {
  /**
   * Quietly keeps what is on the page until the new state is complete. With `keep`, it stays there also
   * if that never arrives.
   */
  readonly read: (isQuiet: boolean, onFailure?: 'show' | 'keep') => Promise<void>;
}

/** Whether nothing newer has begun since. */
interface Turn {
  readonly reading: Reading;
  readonly isCurrent: () => boolean;
  readonly isSameChoice: () => boolean;
}

function showFailure({ list, show }: HeldList, error: unknown, isSameChoice: boolean): void {
  if (list.value.state !== 'ready') {
    list.value = { state: 'failed', error };
  } else if (isSameChoice) {
    show({ chosen: { state: 'failed', error } });
  }
}

/** With further pages on their way, the first one cannot be continued by hand yet. */
function shownFirst(known: ReadyChoice | null, pages: number): ChosenBoards {
  if (known === null) return { state: 'loading' };
  return pages > 1 ? { ...known, isGrowing: true } : known;
}

/** If the further pages never arrive, the person can ask for them again. */
function stopGrowing({ list, show }: HeldList): void {
  const chosen = chosenIn(list.value);
  if (chosen?.isGrowing === true) show({ chosen: { ...chosen, isGrowing: false } });
}

function isLoading(list: BoardList): boolean {
  return list.state === 'loading' || (list.state === 'ready' && list.chosen.state === 'loading');
}

/** What is on the page can stay, but what was still loading may have been given up for this. */
function endFailed(
  held: HeldList,
  { isSameChoice }: Turn,
  { error, onFailure }: { readonly error: unknown; readonly onFailure: 'show' | 'keep' },
): void {
  if (onFailure === 'keep' && !isLoading(held.list.value)) stopGrowing(held);
  else showFailure(held, error, isSameChoice());
}

export function boardPages(
  held: HeldList,
  place: () => BoardPlace,
  choice: () => BoardChoice,
  pagesAtFirst: number,
): BoardPages {
  const { list, put, show } = held;
  // Until as many have arrived as somebody has left behind who comes back to the page.
  let pagesLeft = pagesAtFirst;
  const reads = countTurns();
  const { turns, ...chosenPart } = chosenPages(held, () => ({ ...place(), ...choice() }));

  async function readAll(isQuiet: boolean, turn: Turn): Promise<void> {
    const { isCurrent, isSameChoice, reading } = turn;
    const pages = Math.max(pagesIn(list.value), pagesLeft);
    const first = await loadBoards({ ...place(), sort: 'visited' }, null);
    if (!isCurrent()) return;
    const isVast = isVastIn(list.value, first);
    // Without a choice, the first page is already what the person wants to see.
    const known = isUsual(choice()) ? chosenFrom(first) : null;
    const wanted = { ...place(), ...choice(), ...peopleIn({ isVast }) };
    const choosing = readChosen(wanted, pages, known);
    // Its failure counts once the favorites are there.
    choosing.catch(() => undefined);
    // The switch for them stands above the boards, which must not move later.
    const favorites = await favoritesOf(place(), first, { choice: choice(), chosen: choosing });
    if (!isCurrent()) return;
    const parts = { visited: first.items, hasMore: first.next !== null, favorites, isVast };
    if (isSameChoice() && (!isQuiet || chosenIn(list.value) === null)) {
      put({ state: 'ready', ...parts, chosen: shownFirst(known, pages) }, reading);
    }
    const chosen = await choosing;
    if (!isCurrent()) return;
    // Another choice since then has a request of its own.
    show({ ...parts, ...(isSameChoice() && { chosen }) }, reading);
    pagesLeft = 1;
  }

  return {
    ...chosenPart,
    loadChosen: () => {
      pagesLeft = 1;
      return chosenPart.loadChosen();
    },
    read: async (isQuiet, onFailure = 'show') => {
      const reading = held.startReading();
      const turn = { reading, isCurrent: reads.begin(), isSameChoice: turns.begin() };
      try {
        await readAll(isQuiet, turn);
      } catch (error) {
        if (turn.isCurrent()) endFailed(held, turn, { error, onFailure });
      }
    },
  };
}
