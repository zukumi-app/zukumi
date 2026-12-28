import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { dismissNotices, notices } from '../notice/notices';
import { useAttempt } from './use-attempt';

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

const refuse = (code: 'step_changed' | 'forbidden') => () => Promise.reject(new ApiError(code));

it('with a second click while the first still runs should do it only once', async () => {
  const { attempt, isBusy } = useAttempt();
  const action = vi.fn(() => Promise.withResolvers<never>().promise);
  void attempt(action);

  const isDone = await attempt(action);

  expect(isDone).toBe(false);
  expect(action).toHaveBeenCalledOnce();
  expect(isBusy.value).toBe(true);
});

it('with someone else faster should say what has happened in the workshop', async () => {
  const { attempt } = useAttempt();

  const isDone = await attempt(refuse('step_changed'));

  expect(isDone).toBe(false);
  expect(notices.value[0]?.text).toBe('workshop.problem.step_changed');
});

it('with a problem that is not about workshops should use the usual words', async () => {
  const { attempt } = useAttempt();

  await attempt(refuse('forbidden'));

  expect(notices.value[0]?.text).toBe('the usual words');
});

it('with words of its own for a problem should prefer them', async () => {
  const { attempt } = useAttempt();

  await attempt(refuse('forbidden'), { forbidden: 'Only the facilitator can do this.' });

  expect(notices.value[0]?.text).toBe('Only the facilitator can do this.');
});

it('with a failure should allow the next attempt', async () => {
  const { attempt } = useAttempt();
  await attempt(refuse('forbidden'));

  const isDone = await attempt(() => Promise.resolve());

  expect(isDone).toBe(true);
});
