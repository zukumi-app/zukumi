import { shallowRef, type ShallowRef } from 'vue';
import type { BoardList, ReadyList } from './board-list';

export type Update = (list: ReadyList) => ReadyList;

/** How many changes were saved when something was asked for. */
export type Reading = number;

interface Made {
  readonly update: Update;
  /** Its number among the saved changes, `null` on the way to the server. */
  saved: number | null;
}

/** A list with changes that show before the server has them. */
export interface HeldList {
  readonly list: ShallowRef<BoardList>;
  /** Has to be called before anything is asked for, because the answer may not know later changes. */
  readonly startReading: () => Reading;
  /** Shows what has arrived, with the changes its answer may not know of. */
  readonly put: (loaded: ReadyList, reading: Reading) => void;
  /** Without a reading, nothing has arrived. */
  readonly show: (change: Partial<Omit<ReadyList, 'state'>>, reading?: Reading) => void;
  /** Shows the change at once. If it cannot be saved, it is taken back and the caller hears why. */
  readonly change: (
    update: Update,
    save: () => Promise<void>,
    reload: () => Promise<void>,
  ) => Promise<void>;
}

export function holdList(): HeldList {
  const list = shallowRef<BoardList>({ state: 'loading' });
  let made: Made[] = [];
  let savedSoFar = 0;

  /** From the first change the answer may not know of, because later ones can build on it. */
  function missedBy(reading: Reading): readonly Made[] {
    const first = made.findIndex(({ saved }) => saved === null || saved > reading);
    return first === -1 ? [] : made.slice(first);
  }

  function put(loaded: ReadyList, reading: Reading): void {
    list.value = missedBy(reading).reduce((known, { update }) => update(known), loaded);
  }

  return {
    list,
    startReading: () => savedSoFar,
    put,
    show: (parts, reading) => {
      if (list.value.state !== 'ready') return;
      const shown = { ...list.value, ...parts };
      if (reading === undefined) list.value = shown;
      else put(shown, reading);
    },
    change: async (update, save, reload) => {
      const before = list.value;
      if (before.state !== 'ready') return;
      const own: Made = { update, saved: null };
      made.push(own);
      const changed = update(before);
      list.value = changed;
      try {
        await save();
        savedSoFar += 1;
        own.saved = savedSoFar;
      } catch (error) {
        made = made.filter((other) => other !== own);
        // What has been loaded meanwhile must not get lost.
        if (list.value === changed) list.value = before;
        else await reload();
        throw error;
      }
    },
  };
}
