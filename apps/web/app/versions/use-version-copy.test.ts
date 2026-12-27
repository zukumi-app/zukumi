import { boardCopySchema, limits, type BoardDetails } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { copyBoard } from '../api/routes';
import { dismissNotices, notices } from '../notice/notices';
import { useVersionCopy } from './use-version-copy';

vi.mock('../api/routes', () => ({ copyBoard: vi.fn() }));

const version = { id: crypto.randomUUID(), at: '2026-12-24T10:00:00.000Z' };
const board = { id: crypto.randomUUID(), name: 'Workshop' };
const copied = vi.mocked(copyBoard);
const open = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  copied.mockReset().mockResolvedValue({ id: 'copy' } as BoardDetails);
  open.mockReset();
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useFormats', () => shallowRef('en-GB'));
  vi.stubGlobal('useProblemText', () => (error: ApiError) => `problem.${error.code}`);
  vi.stubGlobal(
    'useText',
    () => (key: string, values?: { board: string; date: string }) =>
      values === undefined ? key : `${values.board}, ${values.date}`,
  );
  return () => {
    dismissNotices();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it('SVE-03 AK2: with a version copied should open the new board, named after its day', async () => {
  const { copy } = useVersionCopy({ board, version, open });

  await copy();

  const choice = {
    name: expect.stringMatching(/^Workshop, 24 Dec 2026/) as string,
    withVoteResults: false,
    version: version.id,
  };
  expect(copied).toHaveBeenCalledExactlyOnceWith(board.id, choice, expect.any(String));
  expect(open).toHaveBeenCalledExactlyOnceWith('copy');
});

it('SVE-03 AK2: with the longest name for a board should still send a valid one', async () => {
  const long = { ...board, name: 'x'.repeat(limits.boardNameCharacters) };
  const { copy } = useVersionCopy({ board: long, version, open });

  await copy();

  expect(boardCopySchema.safeParse(copied.mock.calls[0]?.[1]).success).toBe(true);
});

it.each([
  ['forbidden', 'problem.forbidden'],
  ['round_running', 'history.copyPaused'],
  ['not_found', 'history.gone'],
] as const)('SVE-03 AK2: with the answer %s should stay and say why', async (code, words) => {
  copied.mockRejectedValue(new ApiError(code));
  const { copy } = useVersionCopy({ board, version, open });

  await copy();

  expect(open).not.toHaveBeenCalled();
  expect(notices.value[0]?.text).toBe(words);
});

it('SVE-03 AK2: with an answer lost should ask for the same copy again', async () => {
  copied.mockRejectedValueOnce(new ApiError('offline'));
  const { copy } = useVersionCopy({ board, version, open });
  await copy();

  await copy();

  const [first, second] = copied.mock.calls.map(([, , key]) => key);
  expect(second).toBe(first);
  expect(open).toHaveBeenCalledOnce();
});
