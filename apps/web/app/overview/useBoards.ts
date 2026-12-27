import type { BoardSummary, Id, PlaceChange } from '@zukumi/model';
import { shallowRef, type ShallowRef } from 'vue';
import {
  changeBoard,
  changeFavorite,
  loadBoard,
  loadBoards,
  moveToTrash,
  restoreFromTrash,
} from '../api/routes';
import { moveBoard } from '../teams/routes';

export type BoardList =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly boards: readonly BoardSummary[] }
  | { readonly state: 'failed'; readonly error: unknown };

/** Changes appear at once. If one cannot be saved, it is taken back and reported to the caller. */
export interface BoardsState {
  readonly list: Readonly<ShallowRef<BoardList>>;
  /** Shows the first page before the rest has arrived. */
  load(): Promise<void>;
  /** Keeps the list on the page until the new one is complete. */
  refresh(): Promise<void>;
  setFavorite(board: BoardSummary, isFavorite: boolean): Promise<void>;
  rename(board: BoardSummary, name: string): Promise<void>;
  trash(board: BoardSummary): Promise<void>;
  move(board: BoardSummary, place: PlaceChange): Promise<void>;
  restore(board: BoardSummary): Promise<void>;
}

export function useBoards(team: Id | null = null): BoardsState {
  const list = shallowRef<BoardList>({ state: 'loading' });

  function show(boards: readonly BoardSummary[]): void {
    list.value = { state: 'ready', boards };
  }

  async function read(onPage?: typeof show): Promise<void> {
    try {
      show(await loadBoards(onPage, team));
    } catch (error) {
      list.value = { state: 'failed', error };
    }
  }

  async function change(
    apply: (boards: readonly BoardSummary[]) => readonly BoardSummary[],
    save: () => Promise<void>,
  ): Promise<void> {
    const before = list.value;
    if (before.state !== 'ready') return;
    show(apply(before.boards));
    try {
      await save();
    } catch (error) {
      list.value = before;
      throw error;
    }
  }

  return {
    list,
    load: async () => {
      list.value = { state: 'loading' };
      await read(show);
    },
    refresh: read,
    setFavorite: ({ id }, isFavorite) =>
      change(
        (boards) => boards.map((board) => (board.id === id ? { ...board, isFavorite } : board)),
        () => changeFavorite(id, isFavorite),
      ),
    rename: ({ id }, name) =>
      change(
        (boards) => boards.map((board) => (board.id === id ? { ...board, name } : board)),
        async () => {
          // The overview does not know the version, which guards against overwriting others.
          const { version } = await loadBoard(id);
          await changeBoard(id, { name }, version);
        },
      ),
    trash: ({ id }) =>
      change(
        (boards) => boards.filter((board) => board.id !== id),
        () => moveToTrash(id),
      ),
    // Who may do what depends on the place, so the server names it.
    move: async ({ id }, place) => {
      await moveBoard(id, place);
      await read();
    },
    restore: async ({ id }) => {
      await restoreFromTrash(id);
      await read();
    },
  };
}
