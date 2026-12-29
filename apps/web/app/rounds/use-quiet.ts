import { readingMs } from '@zukumi/model/service';
import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { RoundMoment } from './round-moment';

/** Whether the notes have only just been revealed. Whoever opens the board later waits for nothing. */
export function useQuiet(moment: Readonly<Ref<RoundMoment | null>>): Readonly<Ref<boolean>> {
  const isQuiet = shallowRef(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  watch(moment, (now, before) => {
    clearTimeout(timer);
    isQuiet.value = now === null && before !== null && isBeforeReveal(before);
    if (!isQuiet.value) return;
    timer = setTimeout(() => {
      isQuiet.value = false;
    }, readingMs);
  });
  onScopeDispose(() => {
    clearTimeout(timer);
  });
  return isQuiet;
}

/** Everybody only looks at the board, and nothing but the countdown is to be said. */
export function isBeforeReveal({ phase }: RoundMoment): boolean {
  return phase === 'countdown' || phase === 'revealing';
}
