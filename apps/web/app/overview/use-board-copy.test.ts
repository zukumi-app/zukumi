import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { copyBoard } from '../api/routes';
import { whenAllSaved } from '../connection/saved-objects';
import type { BackgroundJob } from '../notice/in-background';
import { useBoardCopy } from './use-board-copy';

type Copy = Awaited<ReturnType<typeof copyBoard>>;

vi.mock(import('../api/routes'), () => ({ copyBoard: vi.fn() }));
vi.mock(import('../connection/saved-objects'), () => ({ whenAllSaved: vi.fn() }));
vi.mock('../notice/in-background', () => ({
  runInBackground: async (job: BackgroundJob<Copy>): Promise<void> => {
    // Fails once and is done again, as if the person had pressed the button.
    await job.work(() => undefined).catch(() => job.work(() => undefined));
  },
}));

const choice = { name: 'Copy of Tools', withVoteResults: false };

beforeEach(() => {
  vi.mocked(copyBoard).mockReset();
  vi.mocked(whenAllSaved).mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  return () => {
    vi.unstubAllGlobals();
  };
});

it('BRD-04 AK1: with changes still on their way should copy only after they are saved', async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  vi.mocked(whenAllSaved).mockReturnValue(promise);
  const copying = useBoardCopy()({ id: 'tools' }, choice);
  await Promise.resolve();
  const callsBefore = vi.mocked(copyBoard).mock.calls.length;

  resolve(undefined);
  await copying;

  expect(callsBefore).toBe(0);
  expect(copyBoard).toHaveBeenCalledExactlyOnceWith('tools', choice, expect.any(String));
});

it('BRD-04 AK1: with a failed copy tried again should keep name and key, and report the copy once', async () => {
  vi.mocked(copyBoard).mockRejectedValueOnce(new ApiError('offline'));
  const copied = vi.fn<() => void>();

  await useBoardCopy()({ id: 'tools' }, choice, copied);

  const [first, second] = vi.mocked(copyBoard).mock.calls;
  expect(second).toEqual(first);
  expect(copied).toHaveBeenCalledOnce();
});
