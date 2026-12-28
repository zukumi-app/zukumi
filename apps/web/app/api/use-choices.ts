import type { Id } from '@zukumi/model';
import { shallowRef } from 'vue';
import { createTurns } from './turns';

export interface Choices<Value> {
  /** What the person has chosen for somebody or something, until the server has answered. */
  waiting: (key: Id) => Value | undefined;
  /** Answers whether it has been saved. */
  choose: (key: Id, value: Value) => Promise<boolean>;
  /** Whether anything is still on its way. */
  readonly isWaiting: () => boolean;
  /** Resolves once everything chosen so far has been answered. */
  readonly settled: () => Promise<void>;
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
  const turns = createTurns();

  /** All in one row, because one choice can decide whether the next is allowed. */
  async function send(key: Id, value: Value): Promise<boolean> {
    let isSaved = false;
    try {
      await turns.take('choices', async () => {
        await save(key, value);
        isSaved = true;
      });
    } catch (error) {
      failed(error);
    }
    return isSaved;
  }

  return {
    waiting: (key) => open.value.get(key)?.value,
    choose: async (key, value) => {
      const choice = { value };
      open.value = new Map([...open.value, [key, choice]]);
      const isSaved = await send(key, value);
      // Meanwhile the person may have chosen something else.
      if (open.value.get(key) === choice) {
        open.value = new Map([...open.value].filter(([each]) => each !== key));
      }
      return isSaved;
    },
    isWaiting: () => open.value.size > 0,
    settled: turns.settled,
  };
}
