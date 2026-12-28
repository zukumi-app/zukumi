import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { attemptPause } from './passing';
import { withPatience } from './patience';

const busy = new ApiError('rate_limited');
let stop: AbortController;

beforeEach(() => {
  vi.useFakeTimers();
  stop = new AbortController();
});

afterEach(() => {
  vi.useRealTimers();
});

it('with a server that is busy for a moment should try again and give the result', async () => {
  const work = vi.fn<() => Promise<string>>().mockRejectedValueOnce(busy).mockResolvedValue('kept');

  const result = withPatience(work, stop.signal);

  await vi.advanceTimersByTimeAsync(attemptPause);
  await expect(result).resolves.toBe('kept');
  expect(work).toHaveBeenCalledTimes(2);
});

it('with a server that stays busy should give up after three attempts', async () => {
  const work = vi.fn<() => Promise<string>>().mockRejectedValue(busy);

  const outcome = expect(withPatience(work, stop.signal)).rejects.toBe(busy);

  await vi.advanceTimersByTimeAsync(5 * attemptPause);
  await outcome;
  expect(work).toHaveBeenCalledTimes(3);
});

it('with a refusal for good should not try again', async () => {
  const refused = new ApiError('quota_exceeded');
  const work = vi.fn<() => Promise<string>>().mockRejectedValue(refused);

  await expect(withPatience(work, stop.signal)).rejects.toBe(refused);

  expect(work).toHaveBeenCalledOnce();
});

it('with nobody waiting any more should not try again', async () => {
  const work = vi.fn<() => Promise<string>>().mockRejectedValue(busy);
  const outcome = expect(withPatience(work, stop.signal)).rejects.toBe(busy);

  stop.abort();

  await vi.advanceTimersByTimeAsync(attemptPause);
  await outcome;
  expect(work).toHaveBeenCalledOnce();
});
