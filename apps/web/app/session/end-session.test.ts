import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { signOut } from '../api/routes';
import { endSession } from './end-session';

vi.mock('../api/routes');

beforeEach(() => {
  vi.resetAllMocks();
});

it('ZUG-03 AK1: with the own session should end it', async () => {
  const isEnded = await endSession('pia');

  expect(isEnded).toBe(true);
  expect(signOut).toHaveBeenCalledExactlyOnceWith(false, 'pia');
});

it('ZUG-03 AK2: with somebody else signed in meanwhile should say that their session stays', async () => {
  vi.mocked(signOut).mockRejectedValue(new ApiError('signed_out'));

  expect(await endSession('pia')).toBe(false);
});

it('with no connection should fail, because the session goes on', async () => {
  vi.mocked(signOut).mockRejectedValue(new ApiError('offline'));

  await expect(endSession('pia')).rejects.toMatchObject({ code: 'offline' });
});
