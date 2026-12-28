import { shallowRef } from 'vue';

export interface Locks {
  /** Whether a request for one of them is on its way. */
  isLocked: (...keys: readonly string[]) => boolean;
  /** Answers how to let go again, or `null` if one of them is taken. */
  lock: (...keys: readonly string[]) => (() => void) | null;
}

/** Keeps the same thing from being asked for twice, without holding up anything else. */
export function useLocks(): Locks {
  const taken = shallowRef<ReadonlySet<string>>(new Set());

  function isLocked(...keys: readonly string[]): boolean {
    return keys.some((key) => taken.value.has(key));
  }

  return {
    isLocked,
    lock: (...keys) => {
      if (isLocked(...keys)) return null;
      taken.value = new Set([...taken.value, ...keys]);
      return () => {
        taken.value = new Set([...taken.value].filter((key) => !keys.includes(key)));
      };
    },
  };
}
