import { limits, type Id } from '@zukumi/model';
import type { BoardSummary } from '@zukumi/model/service';
import { computed, readonly, shallowRef, watch, type Ref } from 'vue';
import type { Boards } from './board-list';

/** How far something has come that is done with one board after the other. */
export interface Progress {
  readonly done: number;
  readonly all: number;
}

/** Boards of a list that the person wants to do something with together. */
export interface PickedBoards {
  readonly isPicking: Readonly<Ref<boolean>>;
  readonly boards: Readonly<Ref<readonly BoardSummary[]>>;
  /** While something is being done with them, nothing else can begin. Otherwise `null`. */
  readonly progress: Readonly<Ref<Progress | null>>;
  readonly report: (progress: Progress | null) => void;
  readonly has: (board: Id) => boolean;
  /** Tells whether there was room for it. */
  readonly toggle: (board: BoardSummary) => boolean;
  readonly start: () => void;
  readonly stop: () => void;
  /** Keeps only those that something is left to do with. */
  readonly keep: (boards: readonly Id[]) => void;
}

/** Follows what the list shows, because place and right of a board can change once it is picked. */
export function usePicked(shown: () => Boards): PickedBoards {
  const isPicking = shallowRef(false);
  const picked = shallowRef<ReadonlyMap<Id, BoardSummary>>(new Map());

  const progress = shallowRef<Progress | null>(null);

  watch(
    shown,
    (boards) => {
      const known = new Map(boards.map((board) => [board.id, board]));
      picked.value = new Map([...picked.value].map(([id, board]) => [id, known.get(id) ?? board]));
    },
    { flush: 'sync' },
  );

  function set(isActive: boolean): void {
    isPicking.value = isActive;
    picked.value = new Map();
  }

  return {
    isPicking: readonly(isPicking),
    boards: computed(() => [...picked.value.values()]),
    progress: readonly(progress),
    report: (now) => {
      progress.value = now;
    },
    has: (board) => picked.value.has(board),
    toggle: (board) => {
      const next = new Map(picked.value);
      if (!next.delete(board.id)) {
        if (next.size >= limits.boardsAtOnce) return false;
        next.set(board.id, board);
      }
      picked.value = next;
      return true;
    },
    start: () => {
      set(true);
    },
    stop: () => {
      set(false);
    },
    keep: (boards) => {
      picked.value = new Map([...picked.value].filter(([id]) => boards.includes(id)));
    },
  };
}
