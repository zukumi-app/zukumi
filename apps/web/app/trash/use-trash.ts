import type { TrashedBoard } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { failureCode } from '../api/request';
import { restoreFromTrash } from '../api/routes';
import { eraseBoard, loadTrash } from './routes';

export type TrashList =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly boards: readonly TrashedBoard[] }
  | { readonly state: 'failed'; readonly error: unknown };

/** Changes report a failure to the caller. The list stays as it was, unless it turns out to be old. */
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

  async function load(): Promise<void> {
    list.value = { state: 'loading' };
    try {
      list.value = { state: 'ready', boards: await loadTrash() };
    } catch (error) {
      list.value = { state: 'failed', error };
    }
  }

  return {
    list,
    load,
    restore: async (board) => {
      await restoreFromTrash(board.id);
      replace(board, []);
    },
    erase: async (board) => {
      try {
        await eraseBoard(board);
      } catch (error) {
        // Somebody has brought the board back since. What is there now needs a new decision.
        if (['version_mismatch', 'not_found'].includes(failureCode(error))) await load();
        throw error;
      }
      // The deletion runs on its own and may take a moment.
      replace(board, [{ ...board, isErasing: true }]);
    },
  };
}
