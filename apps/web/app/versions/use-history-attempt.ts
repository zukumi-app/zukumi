import type { FailureCode } from '~/api/request';
import { useAttempt } from '~/workshop/use-attempt';

/** Changes of versions and deleted objects, with words for what can go wrong here. */
export function useHistoryAttempt(): Pick<ReturnType<typeof useAttempt>, 'isBusy' | 'attempt'> {
  const text = useText();
  const { isBusy, attempt } = useAttempt();
  const special = (): Partial<Record<FailureCode, string>> => ({
    not_found: text('history.gone'),
    round_running: text('history.paused'),
    too_many_versions: text('history.full'),
    version_mismatch: text('history.changed'),
  });
  return {
    isBusy,
    attempt: (action, more = {}) => attempt(action, { ...special(), ...more }),
  };
}
