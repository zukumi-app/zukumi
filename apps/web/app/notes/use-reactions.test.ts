import { ApiError } from '../api/request';
import type { NoteReactions } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { loadReactions, react } from './routes';
import { signedIn, somebody } from '../session/test-support';
import { useReactions, withOwn } from './use-reactions';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});
vi.mock('./routes');

const failed = vi.fn<() => void>();
const seen: NoteReactions = { object: 'note', counts: { heart: 2, idea: 1 }, own: 'heart' };

beforeEach(() => {
  vi.resetAllMocks();
  signedIn.value = somebody('mira');
  vi.mocked(loadReactions).mockResolvedValue([seen]);
});

it('NOT-08 AK2: with reactions should show their numbers and mark the own one', async () => {
  const { badges, refresh } = useReactions('board', failed);

  await refresh();

  expect(badges.value).toEqual([
    { object: 'note', corner: 'left', text: '❤️ 2', isStrong: true },
    { object: 'note', corner: 'left', text: '💡 1', isStrong: false },
  ]);
});

it('NOT-08 AK2: with another reaction should replace the own one at once', async () => {
  vi.mocked(react).mockReturnValue(
    new Promise(() => {
      // Never settles.
    }),
  );
  const { byNote, refresh, toggle } = useReactions('board', failed);
  await refresh();

  void toggle('note', 'idea');

  expect(byNote.value.get('note')).toEqual({
    object: 'note',
    counts: { heart: 1, idea: 2 },
    own: 'idea',
  });
});

it('with the same reaction again should take it back', async () => {
  vi.mocked(react).mockResolvedValue(withOwn(seen, null));
  const { refresh, toggle } = useReactions('board', failed);
  await refresh();

  await toggle('note', 'heart');

  expect(react).toHaveBeenCalledExactlyOnceWith('board', 'note', null);
});

it('with a refusal should show the numbers from before', async () => {
  const refusal = new ApiError('forbidden');
  vi.mocked(react).mockRejectedValue(refusal);
  const { byNote, refresh, toggle } = useReactions('board', failed);
  await refresh();

  await toggle('note', 'laugh');

  expect(byNote.value.get('note')).toEqual(seen);
  expect(failed).toHaveBeenCalledWith(refusal);
});

it('with a note that is gone should show the numbers from before and say nothing', async () => {
  vi.mocked(react).mockRejectedValue(new ApiError('not_found'));
  const { byNote, refresh, toggle } = useReactions('board', failed);
  await refresh();

  await toggle('note', 'laugh');

  expect(byNote.value.get('note')).toEqual(seen);
  expect(failed).not.toHaveBeenCalled();
});

it('NOT-08 AK2: with the choice changed on the way should send one after the other, but not hold up other notes', async () => {
  const first = Promise.withResolvers<NoteReactions>();
  vi.mocked(react).mockReturnValueOnce(first.promise);
  vi.mocked(react).mockImplementation((_board, object, own) =>
    Promise.resolve({
      ...seen,
      object,
      own,
    }),
  );
  const { byNote, refresh, toggle } = useReactions('board', failed);
  await refresh();
  const sent = () => vi.mocked(react).mock.calls.map(([, note, emoji]) => [note, emoji]);

  const both = [toggle('note', 'idea'), toggle('note', 'laugh')];
  await toggle('other', 'heart');
  const meanwhile = sent();
  first.resolve(withOwn(seen, 'idea'));
  await Promise.all(both);

  expect(meanwhile).toEqual([
    ['note', 'idea'],
    ['other', 'heart'],
  ]);
  expect(sent().at(-1)).toEqual(['note', 'laugh']);
  expect(byNote.value.get('note')?.own).toBe('laugh');
});

it('with many changes while loading should load once more and not for each', async () => {
  const { refresh } = useReactions('board', failed);

  await Promise.all([refresh(), refresh(), refresh(), refresh()]);

  expect(loadReactions).toHaveBeenCalledTimes(2);
});

it('with the last reaction gone should leave no number', () => {
  const alone: NoteReactions = { object: 'note', counts: { heart: 1 }, own: 'heart' };

  expect(withOwn(alone, null)).toEqual({ object: 'note', counts: {}, own: null });
});

it('ZUG-03 AK1: with somebody else signed in by then should not react in their name', async () => {
  const first = Promise.withResolvers<NoteReactions>();
  vi.mocked(react).mockReturnValue(first.promise);
  const { toggle } = useReactions('board', failed);
  const both = [toggle('note', 'idea'), toggle('note', 'laugh')];
  await vi.waitUntil(() => vi.mocked(react).mock.calls.length > 0);
  signedIn.value = somebody('jonas');

  first.resolve(withOwn(seen, 'idea'));
  await Promise.all(both);

  expect(react).toHaveBeenCalledExactlyOnceWith('board', 'note', 'idea');
  expect(failed).not.toHaveBeenCalled();
});
