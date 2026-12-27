import type { Id } from '@zukumi/model';
import { shallowRef } from 'vue';

export interface Choices<Value> {
  /** What the person has chosen for somebody or something, until the server has answered. */
  waiting(key: Id): Value | undefined;
  /** Answers whether it has been saved. */
  choose(key: Id, value: Value): Promise<boolean>;
}

/**
 * Choices that show at once, however fast they follow each other. They reach the server one by one. If
 * one fails, only that one is taken back.
 */
export function useChoices<Value>(
  /** Has to show the new state by the time it has worked. */
  save: (key: Id, value: Value) => Promise<void>,
  failed: (error: unknown) => void,
): Choices<Value> {
  const open = shallowRef<ReadonlyMap<Id, { readonly value: Value }>>(new Map());
  let last: Promise<unknown> = Promise.resolve();

  async function send(key: Id, value: Value): Promise<boolean> {
    try {
      await save(key, value);
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  }

  return {
    waiting: (key) => open.value.get(key)?.value,
    choose: async (key, value) => {
      const choice = { value };
      open.value = new Map([...open.value, [key, choice]]);
      const turn = last.then(() => send(key, value));
      last = turn;
      const isSaved = await turn;
      // Meanwhile the person may have chosen something else.
      if (open.value.get(key) === choice) {
        open.value = new Map([...open.value].filter(([each]) => each !== key));
      }
      return isSaved;
    },
  };
}
