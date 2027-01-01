import { shallowRef, watch, type Ref, type ShallowRef } from 'vue';

export interface EarlyConfirmation {
  /** Whether somebody has confirmed early at all, so that a failure is worth a word at the button. */
  readonly hasAsked: Readonly<ShallowRef<boolean>>;
  confirm: () => void;
  /** Whether it still holds. It counts only once. */
  take: () => boolean;
}

/**
 * People may confirm before the drawings are there. That holds only for what is chosen at that moment,
 * and ends with any other choice and with a failure.
 */
export function useEarlyConfirmation(
  isConfirmedAtFirst: boolean,
  choices: readonly Readonly<Ref<unknown>>[],
  hasFailed: Readonly<Ref<boolean>>,
): EarlyConfirmation {
  let isConfirmed = isConfirmedAtFirst;
  const hasAsked = shallowRef(false);
  // At once, because drawings may arrive right after a choice.
  watch(
    [...choices, hasFailed],
    () => {
      isConfirmed = false;
    },
    { flush: 'sync' },
  );
  return {
    hasAsked,
    confirm: () => {
      isConfirmed = !hasFailed.value;
      hasAsked.value = true;
    },
    take: () => {
      const wasConfirmed = isConfirmed;
      isConfirmed = false;
      return wasConfirmed;
    },
  };
}
