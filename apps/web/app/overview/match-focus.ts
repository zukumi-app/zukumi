import { watch } from 'vue';

export interface MatchFocus {
  /** The person wants to go on with the matches, which may already be asked for. */
  readonly leave: (isAsked: boolean) => Promise<void>;
  /** The person goes on elsewhere, so the focus stays with them. */
  readonly stay: () => void;
}

/** Moves the focus to the matches as soon as all of them are there. */
export function matchFocus(isLoading: () => boolean, focus: () => Promise<void>): MatchFocus {
  let isLeaving = false;

  async function goOn(): Promise<void> {
    if (isLoading() || !isLeaving) return;
    isLeaving = false;
    await focus();
  }

  watch(isLoading, goOn);

  return {
    leave: async (isAsked) => {
      isLeaving = true;
      if (isAsked) await goOn();
    },
    stay: () => {
      isLeaving = false;
    },
  };
}
