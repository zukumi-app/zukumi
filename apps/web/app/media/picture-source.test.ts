import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError, requestFile } from '../api/request';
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
