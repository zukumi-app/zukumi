import { shallowRef, type ShallowRef } from 'vue';
import type { BoardList, ReadyList } from './board-list';

export type Update = (list: ReadyList) => ReadyList;

/** A list with changes that show before the server has them. */
export interface HeldList {
  readonly list: ShallowRef<BoardList>;
  /** Has to be called before a list is asked for that may not know the latest changes. */
  readonly startReading: () => void;
  /** Shows what has arrived, with the changes made meanwhile. */
  readonly put: (loaded: ReadyList) => void;
  readonly show: (change: Partial<Omit<ReadyList, 'state'>>) => void;
  /** Shows the change at once. If it cannot be saved, it is taken back and the caller hears why. */
  readonly change: (
    update: Update,
    save: () => Promise<void>,
    reload: () => Promise<void>,
  ) => Promise<void>;
}

export function holdList(): HeldList {
  const list = shallowRef<BoardList>({ state: 'loading' });
  /** Changes on their way to the server. */
  const pending = new Set<Update>();
  /** Changes that answers to requests from before may not know of. */
  let made: Update[] = [];

  function put(loaded: ReadyList): void {
    list.value = made.reduce((known, update) => update(known), loaded);
  }

  return {
    list,
    startReading: () => {
      made = [...pending];
    },
    put,
    show: (parts) => {
      if (list.value.state === 'ready') put({ ...list.value, ...parts });
    },
    change: async (update, save, reload) => {
      const before = list.value;
      if (before.state !== 'ready') return;
      pending.add(update);
      made.push(update);
      const changed = update(before);
      list.value = changed;
      try {
        await save();
        pending.delete(update);
      } catch (error) {
        pending.delete(update);
        made = made.filter((other) => other !== update);
        // What has been loaded meanwhile must not get lost.
        if (list.value === changed) list.value = before;
        else await reload();
        throw error;
      }
    },
  };
}
