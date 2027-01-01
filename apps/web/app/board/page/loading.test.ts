import { fetchLaterParts } from '@zukumi/engine/ahead';
import type { BoardDetails } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick, shallowRef } from 'vue';
import { ApiError } from '~/api/request';
import { loadDocument } from '~/api/board-content';
import { changeBoard, changeFavorite, findBoard } from '~/api/routes';
import { showNotice } from '~/notice/notices';
import { refreshSession } from '~/session/session';
import { boardDetailsOf, signedIn, somebody } from '~/session/test-support';
import { usePageFavorite, usePageLoading, usePageSaving } from './loading';

vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe, refreshSession: vi.fn(() => Promise.resolve()) };
});
vi.mock('~/api/routes');
vi.mock(import('~/api/board-content'));
vi.mock('~/notice/notices');
vi.mock(import('@zukumi/engine/ahead'));

const board = shallowRef<BoardDetails | null>(null);
let leave: () => void;
const refresh = vi.fn<() => Promise<void>>();
const base = { id: 'board', problemText: () => 'Not saved', text: (key: string) => key };

beforeEach(() => {
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('onBeforeUnmount', (act: () => void) => {
    leave = act;
  });
  board.value = boardDetailsOf();
  signedIn.value = somebody('mira');
  refresh.mockResolvedValue();
  return () => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  };
});

const openSaving = () => usePageSaving({ base, opened: { board }, loading: { refresh } });

it('with two changes one after the other should send the second with the version of the first', async () => {
  const saved = Promise.withResolvers<BoardDetails>();
  vi.mocked(changeBoard)
    .mockReturnValueOnce(saved.promise)
    .mockResolvedValueOnce(boardDetailsOf({ name: 'Plans', language: 'de', version: 3 }));
  const { change, changesUnderWay } = openSaving();

  const both = [change({ name: 'Plans' }), change({ language: 'de' })];
  await nextTick();
  const during = [
    board.value?.name,
    changesUnderWay.value,
    vi.mocked(changeBoard).mock.calls.length,
  ];
  saved.resolve(boardDetailsOf({ name: 'Plans', version: 2 }));
  await Promise.all(both);

  expect(during).toEqual(['Plans', 1, 1]);
  expect(vi.mocked(changeBoard).mock.calls).toEqual([
    ['board', { name: 'Plans' }, 1],
    ['board', { language: 'de' }, 2],
  ]);
  expect(board.value).toMatchObject({ name: 'Plans', language: 'de', version: 3 });
  expect(changesUnderWay.value).toBe(0);
});

it('ZUG-03 AK1: with somebody else signed in by then should not change the board in their name', async () => {
  const saved = Promise.withResolvers<BoardDetails>();
  vi.mocked(changeBoard).mockReturnValue(saved.promise);
  const { change } = openSaving();
  const both = [change({ name: 'Plans' }), change({ language: 'de' })];
  await nextTick();
  signedIn.value = somebody('jonas');

  saved.resolve(boardDetailsOf({ name: 'Plans', version: 2 }));
  await Promise.all(both);

  expect(changeBoard).toHaveBeenCalledExactlyOnceWith('board', { name: 'Plans' }, 1);
});

it('with a change that fails should take it back and say so', async () => {
  vi.mocked(changeBoard).mockRejectedValue(new ApiError('offline'));
  const { change, changesUnderWay } = openSaving();

  await change({ name: 'Plans' });

  expect(board.value).toEqual(boardDetailsOf());
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'Not saved' });
  expect(refresh).not.toHaveBeenCalled();
  expect(changesUnderWay.value).toBe(0);
});

it('with a change of somebody else in between should load the board again', async () => {
  vi.mocked(changeBoard).mockRejectedValue(new ApiError('version_mismatch'));
  const { change } = openSaving();

  await change({ name: 'Plans' });

  expect(refresh).toHaveBeenCalledOnce();
  expect(showNotice).toHaveBeenCalledOnce();
});

it('with a favorite just chosen should show it before the server has answered', async () => {
  const saved = Promise.withResolvers<undefined>();
  vi.mocked(changeFavorite).mockReturnValue(saved.promise);
  const { switchFavorite, withChoice } = usePageFavorite({ base, opened: { board } });

  const switched = switchFavorite();
  const during = [withChoice(boardDetailsOf()).isFavorite, board.value?.isFavorite];
  saved.resolve(undefined);
  await switched;

  expect(during).toEqual([true, false]);
  expect(board.value?.isFavorite).toBe(true);
});

it('with a favorite that could not be saved should show the board as before', async () => {
  vi.mocked(changeFavorite).mockRejectedValue(new ApiError('offline'));
  const { switchFavorite, withChoice } = usePageFavorite({ base, opened: { board } });

  await switchFavorite();

  expect(withChoice(boardDetailsOf()).isFavorite).toBe(false);
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'Not saved' });
});

const openLoading = () =>
  usePageLoading({
    base,
    opened: { board, closed: shallowRef(null), problem: shallowRef(null) },
    isViewMissing: false,
  });
const content = { epoch: 'epoch', seq: 0, objects: [] };

it('Q-08: with the board still being looked up should already ask for the parts its connectors need', async () => {
  const found = Promise.withResolvers<BoardDetails>();
  vi.mocked(findBoard).mockReturnValue(found.promise);
  vi.mocked(loadDocument).mockResolvedValue(content);

  const loading = openLoading().load();
  const before = vi.mocked(fetchLaterParts).mock.calls.length;
  found.resolve(boardDetailsOf());
  await loading;

  expect(before).toBe(1);
});

it('BRD-05: with the board still being looked up should already load what is on it, and only once', async () => {
  const found = Promise.withResolvers<BoardDetails>();
  vi.mocked(findBoard).mockReturnValue(found.promise);
  vi.mocked(loadDocument).mockResolvedValue(content);
  const { load, loadDocument: take } = openLoading();

  const loading = load();
  const before = vi.mocked(loadDocument).mock.calls.length;
  found.resolve(boardDetailsOf());
  await loading;

  expect(before).toBe(1);
  expect(await take()).toBe(content);
  expect(loadDocument).toHaveBeenCalledOnce();
});

it('with a board opened in a tab that is open for long should learn what the organization allows now', async () => {
  const session = Promise.withResolvers<undefined>();
  vi.mocked(refreshSession).mockReturnValue(session.promise);
  vi.mocked(findBoard).mockResolvedValue(boardDetailsOf({ name: 'Plans' }));
  vi.mocked(loadDocument).mockResolvedValue(content);

  await openLoading().load();

  expect(refreshSession).toHaveBeenCalledOnce();
  expect(board.value?.name).toBe('Plans');
});

it('with something changed by others should also learn what the organization allows now', async () => {
  vi.mocked(findBoard).mockResolvedValue(boardDetailsOf({ name: 'Plans' }));
  const { refresh: lookUp } = openLoading();

  await lookUp();

  expect(board.value?.name).toBe('Plans');
  expect(refreshSession).toHaveBeenCalledOnce();
});

it('with the board needed again later should load the present contents', async () => {
  vi.mocked(findBoard).mockResolvedValue(boardDetailsOf());
  vi.mocked(loadDocument).mockResolvedValue(content);
  const { load, loadDocument: take } = openLoading();
  await load();
  await take();

  await take();

  expect(loadDocument).toHaveBeenCalledTimes(2);
});

it('ZUG-10 AK5: with a reason needed first should load the contents only after it was given', async () => {
  vi.mocked(findBoard).mockResolvedValue({ ...boardDetailsOf(), right: 'none', needsReason: true });
  vi.mocked(loadDocument)
    .mockRejectedValueOnce(new ApiError('reason_needed'))
    .mockResolvedValueOnce(content);
  const { load, loadDocument: take } = openLoading();
  await load();

  expect(await take()).toBe(content);
});

it('with the page left should stop loading', async () => {
  vi.mocked(findBoard).mockResolvedValue(boardDetailsOf());
  vi.mocked(loadDocument).mockResolvedValue(content);
  await openLoading().load();

  leave();

  expect(vi.mocked(loadDocument).mock.calls[0]?.[1].aborted).toBe(true);
});
