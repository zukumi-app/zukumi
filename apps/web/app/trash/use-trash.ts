import type { TrashedBoard } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { restoreFromTrash } from '../api/routes';
import { eraseBoard, loadTrash } from './routes';

export type TrashList =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly boards: readonly TrashedBoard[] }
  | { readonly state: 'failed'; readonly error: unknown };

/** Changes report a failure to the caller and leave the list as it was. */
export interface TrashState {
  readonly list: Readonly<ShallowRef<TrashList>>;
  load: () => Promise<void>;
  restore: (board: TrashedBoard) => Promise<void>;
  erase: (board: TrashedBoard) => Promise<void>;
}

export function useTrash(): TrashState {
  const list = shallowRef<TrashList>({ state: 'loading' });

  function replace(board: TrashedBoard, now: readonly TrashedBoard[]): void {
    if (list.value.state !== 'ready') return;
    const boards = list.value.boards.flatMap((entry) => (entry.id === board.id ? now : [entry]));
    list.value = { state: 'ready', boards };
  }

  return {
    list,
    load: async () => {
      list.value = { state: 'loading' };
      try {
        list.value = { state: 'ready', boards: await loadTrash() };
      } catch (error) {
        list.value = { state: 'failed', error };
      }
    },
    restore: async (board) => {
      await restoreFromTrash(board.id);
      replace(board, []);
    },
    erase: async (board) => {
      await eraseBoard(board.id, board.name);
      // The deletion runs on its own and may take a moment.
      replace(board, [{ ...board, isErasing: true }]);
    },
  };
}
