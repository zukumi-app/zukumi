import type { BoardSummary, PlaceChange } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { ApiError, failureCode } from '../api/request';
import {
  changeBoard,
  changeFavorite,
  loadBoard,
  moveToTrash,
  restoreFromTrash,
} from '../api/routes';
import { createTurns } from '../api/turns';
import { moveBoard } from '../teams/routes';
import { withFavorite, withName, without, type BoardList, type Boards } from './board-list';
import { boardPages, type BoardPlace } from './board-pages';
import type { BoardChoice } from './choice';
import { eachBoard, type Outcome, type Tell } from './each-board';
import { holdList, type HeldList } from './held-list';

/** Changes appear at once. If one cannot be saved, it is taken back and reported to the caller. */
export interface BoardsState {
  readonly list: Readonly<ShallowRef<BoardList>>;
  /**
   * Whether the first picture is not complete yet. Later choices load without it, because then nothing
   * else on the page has to wait.
   */
  readonly isArriving: Readonly<ShallowRef<boolean>>;
  /** Shows the boards visited last before the rest of a long list has arrived. */
  readonly load: () => Promise<void>;
  /** Keeps what is on the page until the new state is complete. */
  readonly refresh: () => Promise<void>;
  /** Only the part the person can choose, after a change of the choice or a failure. */
  readonly loadChosen: () => Promise<void>;
  /** Adds the next page to the chosen boards. Reports a failure to the caller. */
  readonly loadMore: () => Promise<void>;
  readonly setFavorite: (board: BoardSummary, isFavorite: boolean) => Promise<void>;
  readonly rename: (board: BoardSummary, name: string) => Promise<void>;
  readonly trash: (board: BoardSummary) => Promise<void>;
  readonly move: (board: BoardSummary, place: PlaceChange) => Promise<void>;
  readonly restore: (board: BoardSummary) => Promise<void>;
  readonly moveAll: (boards: Boards, place: PlaceChange, tell?: Tell) => Promise<Outcome>;
  /** Each board leaves the list when it is its turn. */
  readonly trashAll: (boards: Boards, tell?: Tell) => Promise<Outcome>;
  readonly restoreAll: (boards: Boards) => Promise<Outcome>;
}

/** The overview does not know the version, so the name it shows tells whether somebody was faster. */
async function saveName(board: BoardSummary, name: string): Promise<void> {
  const { name: current, version } = await loadBoard(board.id);
  // An earlier attempt has worked, only its answer got lost.
  if (current === name) return;
  if (current !== board.name) throw new ApiError('version_mismatch');
  await changeBoard(board.id, { name }, version);
}

/** Whether favourites may be left on later pages, with none left among the known ones. */
function mayHaveOthers(list: BoardList): boolean {
  return list.state === 'ready' && list.favorites.length === 0 && list.hasMore;
}

/** What shows in the list before the server has it. */
function changesAtOnce(
  { list, change }: HeldList,
  choice: () => BoardChoice,
  refresh: () => Promise<void>,
  refreshOrKeep: () => Promise<void>,
): Pick<BoardsState, 'setFavorite' | 'rename' | 'trash'> {
  // Each name builds on the one before it.
  const turns = createTurns();

  return {
    setFavorite: async (board, isFavorite) => {
      await change(
        (before) => withFavorite(before, board, isFavorite, choice().show === 'favorites'),
        () => changeFavorite(board.id, isFavorite),
        refresh,
      );
      if (mayHaveOthers(list.value)) void refreshOrKeep();
    },
    rename: async (board, name) => {
      try {
        await change(
          (before) => withName(before, board, name, choice().sort === 'name'),
          () => turns.take(board.id, () => saveName(board, name)),
          refresh,
        );
        // With the new name, the board may no longer be among the matches.
        if (choice().text !== '') await refresh();
      } catch (error) {
        // The person decides once they see the name somebody else has given.
        if (failureCode(error) === 'version_mismatch') await refresh();
        throw error;
      }
    },
    trash: async (board) => {
      await change(
        (before) => without(before, board),
        () => moveToTrash(board.id),
        refresh,
      );
      if (board.isFavorite && mayHaveOthers(list.value)) void refreshOrKeep();
    },
  };
}

export function useBoards(
  place: () => BoardPlace,
  choice: () => BoardChoice,
  /** Only for the list that comes first. */
  pagesAtFirst = 1,
): BoardsState {
  const held = holdList();
  const { list } = held;
  const isArriving = shallowRef(true);
  let loads = 0;
  const { read, loadChosen, loadMore } = boardPages(held, place, choice, pagesAtFirst);
  const refresh = (): Promise<void> => read(true);
  const refreshOrKeep = (): Promise<void> => read(true, 'keep');
  const { setFavorite, rename, trash } = changesAtOnce(held, choice, refresh, refreshOrKeep);

  /** Who may do what depends on the place, so the server names it afterwards. */
  async function andRefresh(work: Promise<unknown>): Promise<void> {
    await work;
    await refresh();
  }

  /**
   * Whatever was done shows the state of the server. Without a connection, the list stays as it is
   * instead of making room for an error.
   */
  async function together(work: Promise<Outcome>): Promise<Outcome> {
    const outcome = await work;
    if (outcome.reason === null) await refresh();
    else void refreshOrKeep();
    return outcome;
  }

  /** While the list loads anew there is nothing to take the board off. */
  const trashNext = (board: BoardSummary): Promise<void> =>
    list.value.state === 'ready' ? trash(board) : moveToTrash(board.id);

  return {
    list,
    isArriving,
    load: async () => {
      loads += 1;
      const own = loads;
      list.value = { state: 'loading' };
      isArriving.value = true;
      await read(false);
      if (own === loads) isArriving.value = false;
    },
    refresh,
    loadChosen,
    loadMore,
    setFavorite,
    rename,
    trash,
    move: ({ id }, target) => andRefresh(moveBoard(id, target)),
    restore: ({ id }) => andRefresh(restoreFromTrash(id)),
    moveAll: (boards, target, tell) =>
      together(eachBoard(boards, ({ id }) => moveBoard(id, target), tell)),
    trashAll: (boards, tell) => together(eachBoard(boards, trashNext, tell)),
    restoreAll: (boards) => together(eachBoard(boards, ({ id }) => restoreFromTrash(id))),
  };
}
