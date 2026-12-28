import type { Id } from '@zukumi/model';
import type { BoardSummary } from '@zukumi/model/service';
import { loadBoards } from '../api/routes';
import { longList } from './arrange';
import { joined, pagesIn, type BoardList, type ReadyChoice } from './board-list';
import type { BoardChoice } from './choice';
import type { HeldList } from './held-list';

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
}

/** The chosen boards, `null` unless they are on the page. */
function chosenIn(list: BoardList): ReadyChoice | null {
  return list.state === 'ready' && list.chosen?.state === 'ready' ? list.chosen : null;
}

/** The part of a long list that the person can choose. */
function chosenPages(
  { list, show }: HeldList,
  wanted: () => BoardPlace & BoardChoice,
): ChosenPages {
  const turns = countTurns();
  return {
    turns,
    loadChosen: async () => {
      if (list.value.state !== 'ready' || list.value.chosen === null) return;
      const isCurrent = turns.begin();
      // What is there belongs to the choice before, and so does its position.
      show({ chosen: { state: 'loading' } });
      try {
        const chosen = await readChosen(wanted(), 1);
        if (isCurrent()) show({ chosen });
      } catch (error) {
        if (isCurrent()) show({ chosen: { state: 'failed', error } });
      }
    },
    loadMore: async () => {
      const next = chosenIn(list.value)?.next ?? null;
      if (next === null) return;
      const isCurrent = turns.current();
      const page = await loadBoards(wanted(), next);
      const now = chosenIn(list.value);
      if (!isCurrent() || now === null) return;
      // Pressed twice, the same page arrives twice.
      if (now.next !== next) return;
      show({ chosen: { ...now, boards: joined(now.boards, page.items), next: page.next } });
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
  readonly isCurrent: () => boolean;
  readonly isSameChoice: () => boolean;
}

export function boardPages(
  held: HeldList,
  place: () => BoardPlace,
  choice: () => BoardChoice,
): BoardPages {
  const { list, put, show } = held;
  const reads = countTurns();
  const { turns, loadChosen, loadMore } = chosenPages(held, () => ({ ...place(), ...choice() }));

  function fail(error: unknown, isSameChoice: boolean): void {
    if (list.value.state !== 'ready' || list.value.chosen === null) {
      list.value = { state: 'failed', error };
    } else if (isSameChoice) {
      show({ chosen: { state: 'failed', error } });
    }
  }

  async function readAll(isQuiet: boolean, { isCurrent, isSameChoice }: Turn): Promise<void> {
    const pages = pagesIn(list.value);
    const { items: visited, next } = await loadBoards({ ...place(), sort: 'visited' }, null);
    if (!isCurrent()) return;
    if (visited.length < longList && next === null) {
      put({ state: 'ready', visited, favorites: [], chosen: null });
      return;
    }
    if (!isQuiet || chosenIn(list.value) === null) {
      put({ state: 'ready', visited, favorites: [], chosen: { state: 'loading' } });
    }
    const [{ items: favorites }, chosen] = await Promise.all([
      loadBoards({ ...place(), show: 'favorites', sort: 'name' }, null),
      readChosen({ ...place(), ...choice() }, pages),
    ]);
    if (!isCurrent()) return;
    // Another choice since then has a request of its own.
    show({ visited, favorites, ...(isSameChoice() && { chosen }) });
  }

  return {
    loadChosen,
    loadMore,
    read: async (isQuiet, onFailure = 'show') => {
      const isCurrent = reads.begin();
      const isSameChoice = turns.begin();
      held.startReading();
      try {
        await readAll(isQuiet, { isCurrent, isSameChoice });
      } catch (error) {
        if (isCurrent() && onFailure === 'show') fail(error, isSameChoice());
      }
    },
  };
}
