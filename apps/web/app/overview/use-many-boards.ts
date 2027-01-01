import type { BoardSummary, PlaceChange } from '@zukumi/model/service';
import { nextTick } from 'vue';
import { dismissNotice, showNotice } from '../notice/notices';
import { rememberPerson } from '../session/same-person';
import type { Boards } from './board-list';
import type { Outcome, Tell } from './each-board';
import type { PickedBoards } from './use-picked';
import type { BoardsState } from './useBoards';

type ManyBoards = Pick<BoardsState, 'moveAll' | 'trashAll' | 'restoreAll'>;

/** How many of all boards it was done with, and why it stopped before the end. */
interface Ending {
  readonly count: number;
  readonly all: number;
  readonly reason: unknown;
}

/**
 * Whatever it was not done with stays picked. `null` if something else is still going on, or if somebody
 * else has signed in, who learns nothing about it.
 */
async function carryOut(
  picked: PickedBoards,
  boards: Boards,
  work: (tell: Tell) => Promise<Outcome>,
  onGone: () => void,
): Promise<Outcome | null> {
  if (picked.progress.value !== null) return null;
  const all = boards.length;
  const isSamePerson = rememberPerson();
  picked.report({ done: 0, all });
  const outcome = await work((done) => {
    picked.report({ done, all });
  }).finally(() => {
    picked.report(null);
  });
  if (!isSamePerson()) return null;
  const finished = new Set(
    boards.filter((board) => !outcome.left.includes(board)).map(({ id }) => id),
  );
  const left = picked.boards.value.map(({ id }) => id).filter((id) => !finished.has(id));
  if (left.length === 0) picked.stop();
  else picked.keep(left);
  await nextTick();
  // Somebody who has gone on elsewhere keeps the focus there.
  if (document.activeElement === document.body) onGone();
  return outcome;
}

/** Says how it ended. */
function useEndings(): {
  readonly moved: (ending: Ending) => string;
  readonly trashed: (ending: Ending) => string;
} {
  const text = useText();
  const problemText = useProblemText();
  return {
    moved: ({ count, all, reason }) => {
      if (reason !== null) {
        return text('overview.movedUntil', { count, all, reason: problemText(reason) });
      }
      return count < all
        ? text('overview.movedSome', { count, all })
        : text('overview.movedAll', { count });
    },
    trashed: ({ count, all, reason }) => {
      if (reason !== null) {
        return text('overview.trashedUntil', { count, all, reason: problemText(reason) });
      }
      return count === all
        ? text('overview.trashedAll', { count })
        : text('overview.trashedSome', { count, all });
    },
  };
}

/** Moves and trashes the picked boards, and says how far it has come and how it ended. */
export function useManyBoards(
  state: ManyBoards,
  /** Called if the focus has lost its place. */
  onGone: () => void,
): {
  readonly moveAll: (picked: PickedBoards, boards: Boards, place: PlaceChange) => Promise<void>;
  readonly trashAll: (picked: PickedBoards) => Promise<void>;
} {
  const text = useText();
  const endings = useEndings();

  async function restoreAll(boards: Boards): Promise<void> {
    const isSamePerson = rememberPerson();
    const notice = showNotice({
      text: text('overview.restoring', { count: boards.length }),
      stays: true,
    });
    const { left } = await state.restoreAll(boards).finally(() => {
      dismissNotice(notice);
    });
    if (left.length === 0 || !isSamePerson()) return;
    showNotice({ text: text('overview.notRestored', { count: left.length }) });
  }

  return {
    moveAll: async (picked, boards, place) => {
      const all = boards.length;
      const work = (tell: Tell): Promise<Outcome> => state.moveAll(boards, place, tell);
      const outcome = await carryOut(picked, boards, work, onGone);
      if (outcome === null) return;
      const { left, reason } = outcome;
      showNotice({ text: endings.moved({ count: all - left.length, all, reason }) });
    },
    trashAll: async (picked) => {
      const all = picked.boards.value.length;
      const allowed = picked.boards.value.filter(({ right }) => right === 'full');
      const work = (tell: Tell): Promise<Outcome> => state.trashAll(allowed, tell);
      const outcome = await carryOut(picked, allowed, work, onGone);
      if (outcome === null) return;
      const { left, reason } = outcome;
      const trashed: BoardSummary[] = allowed.filter((board) => !left.includes(board));
      const count = trashed.length;
      showNotice({
        text: endings.trashed({ count, all, reason }),
        ...(count > 0 && {
          action: { label: text('common.undo'), run: () => void restoreAll(trashed) },
        }),
      });
    },
  };
}
