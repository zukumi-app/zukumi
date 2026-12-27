import { failureCode, type FailureCode } from '../api/request';
import { showNotice } from '../notice/notices';

const known = [
  'contents_hidden',
  'no_votes_left',
  'nothing_running',
  'round_over',
  'round_running',
  'somebody_presents',
  'step_changed',
  'vote_over',
  'vote_running',
] as const;

/** Adds what only happens in a workshop to the usual texts about errors. */
export function useWorkshopProblemText(): (error: unknown) => string {
  const text = useText();
  const problemText = useProblemText();
  return (error) => {
    const code = known.find((candidate) => candidate === failureCode(error));
    return code === undefined ? problemText(error) : text(`workshop.problem.${code}`);
  };
}

/** Runs one request at a time and says what went wrong. Answers whether it worked. */
export function useAttempt(): {
  isBusy: Readonly<Ref<boolean>>;
  /** Texts for errors that mean something special here. */
  attempt: (
    action: () => Promise<void>,
    special?: Partial<Record<FailureCode, string>>,
  ) => Promise<boolean>;
} {
  const explain = useWorkshopProblemText();
  const isBusy = shallowRef(false);

  return {
    isBusy,
    attempt: async (action, special = {}) => {
      if (isBusy.value) return false;
      isBusy.value = true;
      try {
        await action();
        return true;
      } catch (error) {
        showNotice({ text: special[failureCode(error)] ?? explain(error) });
        return false;
      } finally {
        isBusy.value = false;
      }
    },
  };
}
