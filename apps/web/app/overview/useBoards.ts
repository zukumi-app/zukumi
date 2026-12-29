import type { Id } from '@zukumi/model';
import type { BoardSummary, PlaceChange } from '@zukumi/model/service';
import type { ShallowRef } from 'vue';
import {
  changeBoard,
  changeFavorite,
  loadBoard,
  moveToTrash,
  restoreFromTrash,
} from '../api/routes';
import { moveBoard } from '../teams/routes';
import { withFavorite, withName, without, type BoardList, type Boards } from './board-list';
import { boardPages, type BoardPlace } from './board-pages';
import type { BoardChoice } from './choice';
import { eachBoard, type Outcome, type Tell } from './each-board';
import { holdList, type HeldList } from './held-list';

/** Changes appear at once. If one cannot be saved, it is taken back and reported to the caller. */
export interface BoardsState {
  readonly list: Readonly<ShallowRef<BoardList>>;
  /** Shows the boards visited last before the rest of a long list has arrived. */
  readonly load: () => Promise<void>;
  /** Keeps what is on the page until the new state is complete. */
  readonly refresh: () => Promise<void>;
  /** Only the part the person can choose, after a change of the choice or a failure. */
  readonly loadChosen: () => Promise<void>;
  /** Lets the person choose from a few boards as well, or no longer. */
  readonly offerChoice: (isOffered: boolean) => Promise<void>;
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

/** The overview does not know the version, which guards against overwriting others. */
async function saveName(board: Id, name: string): Promise<void> {
  const { version } = await loadBoard(board);
  await changeBoard(board, { name }, version);
}

/** What shows in the list before the server has it. */
function changesAtOnce(
  { change }: HeldList,
  choice: () => BoardChoice,
  refresh: () => Promise<void>,
): Pick<BoardsState, 'setFavorite' | 'rename' | 'trash'> {
  return {
    setFavorite: (board, isFavorite) =>
      change(
        (before) => withFavorite(before, board, isFavorite, choice().show === 'favorites'),
        () => changeFavorite(board.id, isFavorite),
        refresh,
      ),
    rename: (board, name) =>
      change(
        (before) => withName(before, board, name, choice().sort === 'name'),
        () => saveName(board.id, name),
        refresh,
      ),
    trash: (board) =>
      change(
        (before) => without(before, board),
        () => moveToTrash(board.id),
        refresh,
      ),
  };
}

export function useBoards(place: () => BoardPlace, choice: () => BoardChoice): BoardsState {
  const held = holdList();
  const { list } = held;
  const { read, loadChosen, loadMore, offerChoice } = boardPages(held, place, choice);
  const refresh = (): Promise<void> => read(true);
  const { setFavorite, rename, trash } = changesAtOnce(held, choice, refresh);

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
    else void read(true, 'keep');
    return outcome;
  }

  /** While the list loads anew there is nothing to take the board off. */
  const trashNext = (board: BoardSummary): Promise<void> =>
    list.value.state === 'ready' ? trash(board) : moveToTrash(board.id);

  return {
    list,
    load: () => {
      list.value = { state: 'loading' };
      return read(false);
    },
    refresh,
    loadChosen,
    offerChoice,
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
