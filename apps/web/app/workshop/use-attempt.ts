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

/** Can be told texts for errors that mean something special here. */
type Attempt = (
  action: () => Promise<void>,
  special?: Partial<Record<FailureCode, string>>,
) => Promise<boolean>;

/** Runs one request at a time and says what went wrong. Answers whether it worked. */
export function useAttempt(): {
  isBusy: Readonly<Ref<boolean>>;
  attempt: Attempt;
  /** Goes beside all others, for what nobody could ask for a second time. */
  attemptBeside: Attempt;
} {
  const explain = useWorkshopProblemText();
  const isBusy = shallowRef(false);

  const attemptBeside: Attempt = async (action, special = {}) => {
    try {
      await action();
      return true;
    } catch (error) {
      showNotice({ text: special[failureCode(error)] ?? explain(error) });
      return false;
    }
  };

  return {
    isBusy,
    attemptBeside,
    attempt: async (action, special) => {
      if (isBusy.value) return false;
      isBusy.value = true;
      try {
        return await attemptBeside(action, special);
      } finally {
        isBusy.value = false;
      }
    },
  };
}
