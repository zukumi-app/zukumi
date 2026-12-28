import { limits } from '@zukumi/model';
import { boardCopySchema, type BoardDetails } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { copyBoard } from '../api/routes';
import { dismissNotice, notices } from '../notice/notices';
import { useVersionCopy } from './use-version-copy';
import { boardDetailsOf } from '../session/test-support';

vi.mock(import('../api/routes'), () => ({ copyBoard: vi.fn() }));

const version = { id: crypto.randomUUID(), at: '2026-12-24T10:00:00.000Z' };
const board = { id: crypto.randomUUID(), name: 'Workshop' };
/** Nothing else of the new board is looked at here. */
const made = boardDetailsOf({ id: 'copy', name: 'Workshop, 24 Dec' });
const copied = vi.mocked(copyBoard);
const open = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  copied.mockReset().mockResolvedValue(made);
  open.mockReset();
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('useFormats', () => shallowRef('en-GB'));
  vi.stubGlobal('useProblemText', () => (error: ApiError) => `problem.${error.code}`);
  vi.stubGlobal(
    'useText',
    () =>
      (key: string, values: Record<string, string> = {}) =>
        key === 'history.copyName'
          ? `${String(values['board'])}, ${String(values['date'])}`
          : [key, ...Object.values(values)].join(' '),
  );
  return () => {
    for (const { id } of notices.value) dismissNotice(id);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it('SVE-03 AK2: with a version copied should offer to open the new board, named after its day', async () => {
  const { copy } = useVersionCopy({ board, version, open });

  await copy();

  const name: unknown = expect.stringMatching(/^Workshop, 24 Dec 2026/);
  const choice = {
    name,
    withVoteResults: false,
    version: version.id,
  };
  expect(copied).toHaveBeenCalledExactlyOnceWith(board.id, choice, expect.any(String));
  expect(notices.value.map(({ text }) => text)).toEqual(['overview.copied Workshop, 24 Dec']);
  // Whoever has gone on meanwhile stays where they are.
  expect(open).not.toHaveBeenCalled();
  notices.value[0]?.action?.run();
  expect(open).toHaveBeenCalledExactlyOnceWith('copy');
});

it('SVE-03 AK2: with a copy still being made should say so and make no second one', async () => {
  const making = Promise.withResolvers<BoardDetails>();
  copied.mockReturnValue(making.promise);
  const { copy, isCopying } = useVersionCopy({ board, version, open });
  const first = copy();
  await vi.advanceTimersByTimeAsync(1_000);

  await copy();

  expect([isCopying.value, notices.value[0]?.text]).toEqual([true, 'overview.copying']);
  expect(copied).toHaveBeenCalledOnce();
  making.resolve(made);
  await first;
  expect(isCopying.value).toBe(false);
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
});

it('SVE-03 AK2: with "Try again" at the notice should ask for the same copy again', async () => {
  copied.mockRejectedValueOnce(new ApiError('offline'));
  const { copy } = useVersionCopy({ board, version, open });
  await copy();

  const [failure] = notices.value;
  dismissNotice(failure?.id ?? 0);
  failure?.action?.run();
  await vi.advanceTimersByTimeAsync(0);

  const [first, second] = copied.mock.calls.map(([, , key]) => key);
  expect(second).toBe(first);
  expect(notices.value[0]?.text).toMatch(/^overview\.copied/);
});
