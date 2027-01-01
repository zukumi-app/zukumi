import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { loadMe, signOut } from '../api/routes';
import { countWaiting, forgetPerson } from '../connection/kept-work';
import { signOutHere, stillSignedIn } from './leave-provider';
import { tellOtherTabs } from './other-tabs';
import { somebody } from './test-support';

vi.mock('../api/routes');
vi.mock('../connection/kept-work');
vi.mock('./other-tabs');
vi.mock('./tab-data');

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadMe).mockResolvedValue(somebody('pia'));
  vi.mocked(forgetPerson).mockResolvedValue(true);
});

it.each([0, 3, null])(
  'ZUG-03 AK1: with a session going on and %s changes waiting should name the person and the changes',
  async (unsaved) => {
    vi.mocked(countWaiting).mockResolvedValue(unsaved);

    expect(await stillSignedIn()).toEqual({ person: 'pia', unsaved });
    expect(countWaiting).toHaveBeenCalledExactlyOnceWith('pia');
  },
);

it('ZUG-03 AK1: with the session over should find nobody', async () => {
  vi.mocked(loadMe).mockRejectedValue(new ApiError('signed_out'));

  expect(await stillSignedIn()).toBeNull();
});

it('ZUG-03 AK1: with no connection should fail, because somebody may still be signed in', async () => {
  vi.mocked(loadMe).mockRejectedValue(new ApiError('offline'));

  await expect(stillSignedIn()).rejects.toMatchObject({ code: 'offline' });
});

it('ZUG-03 AK1: with signing out should end the session, tell the other tabs and forget the data', async () => {
  const outcome = await signOutHere('pia');

  expect(outcome).toEqual({ isEnded: true, isForgotten: true });
  expect(signOut).toHaveBeenCalledExactlyOnceWith(false, 'pia');
  expect(tellOtherTabs).toHaveBeenCalledExactlyOnceWith('pia');
  expect(forgetPerson).toHaveBeenLastCalledWith('pia');
});

it('ZUG-03 AK2: with somebody else signed in meanwhile should say that their session stays', async () => {
  vi.mocked(signOut).mockRejectedValue(new ApiError('signed_out'));

  expect(await signOutHere('pia')).toEqual({ isEnded: false, isForgotten: true });
});

it('ZUG-03 AK1: with the sign-out failing should keep everything', async () => {
  vi.mocked(signOut).mockRejectedValue(new ApiError('offline'));

  await expect(signOutHere('pia')).rejects.toMatchObject({ code: 'offline' });

  expect(tellOtherTabs).not.toHaveBeenCalled();
  expect(forgetPerson).not.toHaveBeenCalled();
});
