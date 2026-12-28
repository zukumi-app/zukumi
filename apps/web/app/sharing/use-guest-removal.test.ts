import type { PersonRef } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { dismissNotices, notices } from '../notice/notices';
import { removeGuest } from './routes';
import { useGuestRemoval } from './use-guest-removal';

vi.mock('./routes');

const board = 'board-1';
const pia: PersonRef = { id: 'guest-1', name: 'Pia', color: 'berry', label: 'guest' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'the usual words');
  return () => {
    dismissNotices();
    vi.unstubAllGlobals();
  };
});

it('ZUG-06 AK7: with a guest removed by whoever moderates should name them for the warning', async () => {
  const { removed, remove } = useGuestRemoval(board);

  const isRemoved = await remove(pia);

  expect(isRemoved).toBe(true);
  expect(removeGuest).toHaveBeenCalledExactlyOnceWith(board, pia.id);
  expect(removed.value).toEqual(pia);
});

it('ZUG-06 AK7: with the removal refused should say so and claim nothing', async () => {
  vi.mocked(removeGuest).mockRejectedValue(new ApiError('forbidden'));
  const { removed, remove } = useGuestRemoval(board);

  const isRemoved = await remove(pia);

  expect(isRemoved).toBe(false);
  expect(removed.value).toBeNull();
  expect(notices.value.map(({ text }) => text)).toEqual(['the usual words']);
});
