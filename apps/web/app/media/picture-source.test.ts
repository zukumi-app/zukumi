import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError, requestFile } from '../api/request';
import { forgetMemory } from '../session/tab-memory';
import { PictureSource } from './picture-source';

vi.mock('../api/request', { spy: true });

const picture = new Blob(['picture']);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn((blob: Blob) => Promise.resolve(blob)),
  );
  vi.mocked(requestFile).mockReset();
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it('OBJ-07 AK1: with a picture on its way should not ask the server', async () => {
  const source = new PictureSource('board', () => picture);

  await expect(source.load('media')).resolves.toBe(picture);
  expect(requestFile).not.toHaveBeenCalled();
});

it('with a picture shown larger should not ask the server again', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const source = new PictureSource('board', () => undefined);
  await source.load('media');

  await expect(source.load('media')).resolves.toBe(picture);

  expect(requestFile).toHaveBeenCalledOnce();
});

it('with a picture asked for twice before the first answer should ask the server once', async () => {
  const answer = Promise.withResolvers<Blob>();
  vi.mocked(requestFile).mockReturnValue(answer.promise);
  const source = new PictureSource('board', () => undefined);

  const both = Promise.all([source.load('media'), source.load('media')]);
  answer.resolve(picture);

  await expect(both).resolves.toEqual([picture, picture]);
  expect(requestFile).toHaveBeenCalledOnce();
});

it('ZUG-03: with the board closed should keep no picture', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const source = new PictureSource('board', () => undefined);
  await source.load('media');

  source.stop();
  await source.load('media');

  expect(requestFile).toHaveBeenCalledTimes(2);
});

/** Whether it has been answered, one way or the other. */
async function isSettled(loading: Promise<unknown>): Promise<boolean> {
  const settled = vi.fn();
  loading.then(settled, settled);
  await vi.advanceTimersByTimeAsync(0);
  return settled.mock.calls.length > 0;
}

it('ZUG-03: with the person gone should keep no picture', async () => {
  vi.mocked(requestFile).mockResolvedValue(picture);
  const source = new PictureSource('board', () => undefined);
  await source.load('ladder');

  forgetMemory();
  await source.load('ladder');

  expect(requestFile).toHaveBeenCalledTimes(2);
});

it('ZUG-03: with an answer after the person has gone should neither show nor keep it', async () => {
  const late = Promise.withResolvers<Blob>();
  vi.mocked(requestFile).mockReturnValueOnce(late.promise).mockResolvedValue(picture);
  const source = new PictureSource('board', () => undefined);
  const loading = source.load('shed');

  forgetMemory();
  late.resolve(picture);

  expect(await isSettled(loading)).toBe(false);
  expect(vi.mocked(requestFile).mock.calls[0]?.[1].aborted).toBe(true);
  await source.load('shed');
  expect(requestFile).toHaveBeenCalledTimes(2);
  source.stop();
});

it('ZUG-03: with an attempt due after the person has gone should not ask again', async () => {
  vi.mocked(requestFile).mockRejectedValue(new ApiError('signed_out'));
  const source = new PictureSource('board', () => undefined);
  const failure = expect(source.load('shed')).rejects.toMatchObject({ code: 'signed_out' });
  await vi.advanceTimersByTimeAsync(0);

  forgetMemory();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(requestFile).toHaveBeenCalledOnce();
  source.stop();
  await failure;
});

it('with the person back should load what was on its way, also for a version that is open', async () => {
  const late = Promise.withResolvers<Blob>();
  vi.mocked(requestFile)
    .mockReturnValueOnce(late.promise)
    .mockRejectedValueOnce(new ApiError('signed_out'))
    .mockResolvedValue(picture);
  const board = new PictureSource('board', () => undefined);
  const version = new PictureSource('board', () => undefined);
  const loading = Promise.all([board.load('shed'), version.load('tent')]);
  await vi.advanceTimersByTimeAsync(0);
  forgetMemory();
  late.reject(new ApiError('offline'));
  await vi.advanceTimersByTimeAsync(0);

  board.resume();

  await expect(loading).resolves.toEqual([picture, picture]);
  expect(requestFile).toHaveBeenCalledTimes(4);
});

it('WRK-13 AK2: with a picture hidden from the person should not keep it, not even one on its way', async () => {
  const late = Promise.withResolvers<Blob>();
  vi.mocked(requestFile)
    .mockResolvedValueOnce(picture)
    .mockResolvedValueOnce(picture)
    .mockReturnValueOnce(late.promise);
  const shown = new Set(['ladder', 'shed', 'tent']);
  const source = new PictureSource(
    'board',
    () => undefined,
    () => shown,
  );
  await source.load('ladder');
  await source.load('shed');
  const loading = source.load('tent');

  shown.delete('shed');
  shown.delete('tent');
  source.tidy();
  late.resolve(picture);
  await loading;
  vi.mocked(requestFile).mockReset().mockResolvedValue(picture);
  await Promise.all(['ladder', 'shed', 'tent'].map((media) => source.load(media)));

  expect(vi.mocked(requestFile).mock.calls.map(([path]) => path)).toEqual([
    '/api/boards/board/media/shed',
    '/api/boards/board/media/tent',
  ]);
});

it('with the connection back should load what was asked for without one', async () => {
  vi.mocked(requestFile).mockRejectedValueOnce(new ApiError('offline')).mockResolvedValue(picture);
  const source = new PictureSource('board', () => undefined);
  const loading = source.load('media');
  await vi.advanceTimersByTimeAsync(0);

  source.resume();

  await expect(loading).resolves.toBe(picture);
});

it('with a busy server should ask again after a while', async () => {
  vi.mocked(requestFile)
    .mockRejectedValueOnce(new ApiError('unavailable'))
    .mockResolvedValue(picture);
  const loading = new PictureSource('board', () => undefined).load('media');

  await vi.advanceTimersByTimeAsync(10_000);

  await expect(loading).resolves.toBe(picture);
});

it('with a picture that does not exist should fail at once', async () => {
  vi.mocked(requestFile).mockRejectedValue(new ApiError('not_found'));

  await expect(new PictureSource('board', () => undefined).load('media')).rejects.toMatchObject({
    code: 'not_found',
  });
});

it('with the board closed should stop waiting', async () => {
  vi.mocked(requestFile).mockRejectedValue(new ApiError('offline'));
  const source = new PictureSource('board', () => undefined);
  const failure = expect(source.load('media')).rejects.toMatchObject({ code: 'offline' });
  await vi.advanceTimersByTimeAsync(0);

  source.stop();

  await failure;
});
