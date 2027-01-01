import { computed, onScopeDispose, shallowRef, watch, type ComputedRef } from 'vue';
import type { FinalReason } from './live-connection';

const checkEvery = 1000;
/** Whoever goes on to the next note has no field for a moment. */
const quietChecks = 2;
/** After closing the notice, there is time to finish something. */
const quietChecksLater = 60;

export interface EndNotice {
  /** Why the board has ended, as soon as people may be told. */
  readonly ended: ComputedRef<FinalReason | null>;
  /** Hides the notice about a new version until the person has been quiet for a while. */
  readonly postpone: () => void;
}

/**
 * A new version waits until nobody is writing here. Until then changes stay on this device, like
 * without a network. Every other end is told at once.
 */
export function useEndNotice(
  reason: () => FinalReason | null,
  isWriting: () => boolean,
): EndNotice {
  const mayInterrupt = shallowRef(false);
  let timer: ReturnType<typeof setInterval> | undefined;

  function waitForQuiet(needed: number): void {
    clearInterval(timer);
    mayInterrupt.value = false;
    let quiet = 0;
    timer = setInterval(() => {
      quiet = isWriting() ? 0 : quiet + 1;
      if (quiet < needed) return;
      clearInterval(timer);
      mayInterrupt.value = true;
    }, checkEvery);
  }

  watch(
    reason,
    (current) => {
      clearInterval(timer);
      mayInterrupt.value = false;
      if (current === 'protocol_unsupported') waitForQuiet(quietChecks);
    },
    { immediate: true, flush: 'sync' },
  );
  onScopeDispose(() => {
    clearInterval(timer);
  });

  return {
    ended: computed(() => {
      const current = reason();
      return current === 'protocol_unsupported' && !mayInterrupt.value ? null : current;
    }),
    postpone: () => {
      waitForQuiet(quietChecksLater);
    },
  };
}

export function isFieldInUse({
  activeElement,
}: {
  readonly activeElement: { closest: (selector: string) => unknown } | null;
}): boolean {
  return (activeElement?.closest('input, textarea, [contenteditable="true"]') ?? null) !== null;
}

/** Whether something was written that is stored nowhere yet and would be lost with the page. */
export function hasUnsentText(page: { querySelector: (selector: string) => unknown }): boolean {
  return page.querySelector('[data-unsent]') !== null;
}

interface OwnWork {
  readonly waitingObjects: number;
  /** Pictures the server does not have. They only become an object once it has them. */
  readonly waitingPictures: number;
  readonly keptTexts: readonly unknown[];
  readonly undecided: readonly unknown[];
  readonly lateNotes: readonly unknown[];
}

/** Whether some work of the person is only here. Without a storage it goes with the page. */
export function hasOwnWork(work: OwnWork): boolean {
  const { waitingObjects, waitingPictures, keptTexts, undecided, lateNotes } = work;
  const kept = keptTexts.length + undecided.length + lateNotes.length;
  return waitingObjects + waitingPictures + kept > 0;
}
