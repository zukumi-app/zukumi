import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { answerIfOpen } from './answer-request';
import { answerRequest } from './routes';

vi.mock('./routes');

beforeEach(() => {
  vi.resetAllMocks();
});

it('ZUG-13 AK2: with an open request should send the answer and say that it counts', async () => {
  expect(await answerIfOpen('request', 'view')).toBe(true);

  expect(answerRequest).toHaveBeenCalledExactlyOnceWith('request', 'view');
});

it('ZUG-13 AK2: with a request that is settled by now should say so instead of failing', async () => {
  vi.mocked(answerRequest).mockRejectedValue(new ApiError('not_found'));

  expect(await answerIfOpen('request', 'view')).toBe(false);
});

it('ZUG-13 AK2: with the connection lost should fail, because the answer has not arrived', async () => {
  vi.mocked(answerRequest).mockRejectedValue(new ApiError('offline'));

  await expect(answerIfOpen('request', null)).rejects.toThrow('offline');
});
