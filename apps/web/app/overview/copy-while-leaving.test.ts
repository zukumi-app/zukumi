import { beforeEach, expect, it, vi } from 'vitest';
import type { ApiError } from '../api/request';
import { copyBoard } from '../api/routes';
import { followSaving } from '../connection/saved-objects';
import { dismissNotice, notices } from '../notice/notices';
import { useBoardCopy } from './use-board-copy';

vi.mock(import('../api/routes'), () => ({ copyBoard: vi.fn() }));
vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

type OpenBoard = NonNullable<Parameters<typeof followSaving>[0]>;

/** A board with a change that has not reached the server yet. */
const unsaved: OpenBoard = {
  isUnsaved: () => true,
  get view(): OpenBoard['view'] {
    throw new Error('Nobody asks for a single object');
  },
  get state(): OpenBoard['state'] {
    return { connection: { type: 'live' }, status: 'saving' };
  },
};

beforeEach(() => {
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal(
    'useProblemText',
    () =>
      ({ code }: ApiError) =>
        `problem.${code}`,
  );
  followSaving(unsaved);
  return () => {
    followSaving(null);
    for (const { id } of notices.value) dismissNotice(id);
    vi.unstubAllGlobals();
  };
});

it('BRD-04 AK1: with the board left before everything is saved should say that there is no copy, and offer no incomplete one', async () => {
  const copying = useBoardCopy()({ id: 'tools' }, { name: 'Copy', withVoteResults: false });

  followSaving(null);
  await copying;

  expect(copyBoard).not.toHaveBeenCalled();
  expect(notices.value).toMatchObject([{ text: 'problem.board_closed', outlivesBoard: true }]);
  expect(notices.value[0]?.action).toBeUndefined();
});
