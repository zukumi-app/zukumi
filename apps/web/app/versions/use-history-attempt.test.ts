import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { ApiError, type FailureCode } from '../api/request';
import { dismissNotices, notices } from '../notice/notices';
import { useHistoryAttempt } from './use-history-attempt';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  return () => {
    dismissNotices();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it.each<[FailureCode, string]>([
  ['not_found', 'history.gone'],
  ['round_running', 'history.paused'],
  ['too_many_versions', 'history.full'],
  ['forbidden', 'the usual words'],
])('SVE-03: with the answer %s should say what it means for versions: %s', async (code, words) => {
  const { attempt, isBusy } = useHistoryAttempt();

  const isDone = await attempt(() => Promise.reject(new ApiError(code)));

  expect([isDone, isBusy.value]).toEqual([false, false]);
  expect(notices.value[0]?.text).toBe(words);
});

it('SVE-03, ZFL-09 AK2: with words of its own for a refusal should say those', async () => {
  const { attempt } = useHistoryAttempt();

  await attempt(() => Promise.reject(new ApiError('forbidden')), { forbidden: 'full access' });

  expect(notices.value[0]?.text).toBe('full access');
});
