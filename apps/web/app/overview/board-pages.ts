import type { Id } from '@zukumi/model';
import type { BoardSummary, Page } from '@zukumi/model/service';
import { loadBoards } from '../api/routes';
import { longList, mostTiles } from './arrange';
import { joined, pagesIn, type BoardList, type ReadyChoice, type ReadyList } from './board-list';
import { isUsual, type BoardChoice } from './choice';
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

async function readChosen(wanted: BoardPlace & BoardChoice, pages: number): Promise<ReadyChoice> {
  const boards: BoardSummary[] = [];
  let next: string | null = null;
  for (let page = 0; page < pages; page += 1) {
    const loaded = await loadBoards(wanted, next);
    boards.push(...loaded.items);
    next = loaded.next;
    if (next === null) break;
  }
  return { state: 'ready', boards, next };
}

interface ChosenPages {
  readonly turns: Turns;
  readonly loadChosen: () => Promise<void>;
  readonly loadMore: () => Promise<void>;
  /** Lets the person choose from a few boards as well, or no longer. */
  readonly offerChoice: (isWanted: boolean) => Promise<void>;
  readonly isOffered: () => boolean;
}

/** The chosen boards, `null` unless they are on the page. */
function chosenIn(list: BoardList): ReadyChoice | null {
  return list.state === 'ready' && list.chosen?.state === 'ready' ? list.chosen : null;
}

/** Whether there are too many tiles is decided once, so that the look stays while the page is open. */
function sizeOf(
  list: BoardList,
  { items, next }: Page<BoardSummary>,
): Pick<ReadyList, 'isLong' | 'isVast'> {
  return {
    isLong: items.length >= longList || next !== null,
    isVast: list.state === 'ready' ? list.isVast : items.length > mostTiles || next !== null,
  };
}

/** The part of a list that the person can choose. */
function chosenPages(
  { list, show, startReading }: HeldList,
  wanted: () => BoardPlace & BoardChoice,
): ChosenPages {
  const turns = countTurns();
  // An address with a choice shows what has been chosen, however few boards there are.
  let isOffered = !isUsual(wanted());

  async function loadChosen(): Promise<void> {
    if (list.value.state !== 'ready' || list.value.chosen === null) return;
    const isCurrent = turns.begin();
    // What is there belongs to the choice before, and so does its position.
    show({ chosen: { state: 'loading' } });
    const reading = startReading();
    try {
      const chosen = await readChosen(wanted(), 1);
      if (isCurrent()) show({ chosen }, reading);
    } catch (error) {
      if (isCurrent()) show({ chosen: { state: 'failed', error } });
    }
  }

  return {
    turns,
    loadChosen,
    isOffered: () => isOffered,
    offerChoice: async (isWanted) => {
      isOffered = isWanted;
      // What is still on its way must not bring the choice back.
      turns.begin();
      show({ chosen: isWanted ? { state: 'loading' } : null });
      await loadChosen();
    },
    loadMore: async () => {
      const next = chosenIn(list.value)?.next ?? null;
      if (next === null) return;
      const isCurrent = turns.current();
      const reading = startReading();
      const page = await loadBoards(wanted(), next);
      const now = chosenIn(list.value);
      if (!isCurrent() || now === null) return;
      // Pressed twice, the same page arrives twice.
      if (now.next !== next) return;
      const boards = joined(now.boards, page.items);
      show({ chosen: { ...now, boards, next: page.next } }, reading);
    },
  };
}

export interface BoardPages extends Omit<ChosenPages, 'turns' | 'isOffered'> {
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
  if (list.value.state !== 'ready' || list.value.chosen === null) {
    list.value = { state: 'failed', error };
  } else if (isSameChoice) {
    show({ chosen: { state: 'failed', error } });
  }
}

export function boardPages(
  held: HeldList,
  place: () => BoardPlace,
  choice: () => BoardChoice,
): BoardPages {
  const { list, put, show } = held;
  const reads = countTurns();
  const { turns, isOffered, ...chosenPart } = chosenPages(held, () => ({
    ...place(),
    ...choice(),
  }));

  async function readAll(isQuiet: boolean, turn: Turn): Promise<void> {
    const { isCurrent, isSameChoice, reading } = turn;
    const pages = pagesIn(list.value);
    const first = await loadBoards({ ...place(), sort: 'visited' }, null);
    if (!isCurrent()) return;
    const { items: visited } = first;
    const size = sizeOf(list.value, first);
    const ready = { state: 'ready', visited, favorites: [], ...size } as const;
    if (!size.isLong && !isOffered()) {
      put({ ...ready, chosen: null }, reading);
      return;
    }
    if (!isQuiet || chosenIn(list.value) === null) {
      put({ ...ready, chosen: { state: 'loading' } }, reading);
    }
    const [{ items: favorites }, chosen] = await Promise.all([
      loadBoards({ ...place(), show: 'favorites', sort: 'name' }, null),
      readChosen({ ...place(), ...choice() }, pages),
    ]);
    if (!isCurrent()) return;
    // Another choice since then has a request of its own.
    show({ visited, favorites, ...size, ...(isSameChoice() && { chosen }) }, reading);
  }

  return {
    ...chosenPart,
    read: async (isQuiet, onFailure = 'show') => {
      const reading = held.startReading();
      const turn = { reading, isCurrent: reads.begin(), isSameChoice: turns.begin() };
      try {
        await readAll(isQuiet, turn);
      } catch (error) {
        if (turn.isCurrent() && onFailure === 'show') {
          showFailure(held, error, turn.isSameChoice());
        }
      }
    },
  };
}
