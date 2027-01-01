import { beforeEach, expect, it, vi } from 'vitest';
import { forgetMemory } from '../session/tab-memory';
import { openBrowserPictures } from './browser-pictures';
import { preparePicture, type PreparedPicture } from './prepare-picture';
import { uploadPicture } from './upload';
import { noPictureStorage, type PictureStorage } from './waiting-picture';
import {
  done,
  file,
  now,
  open,
  prepareBoard,
  storageFailed,
  wouldAsk,
} from './test-support/pictures';

vi.mock('../api/request', { spy: true });

vi.mock(import('./browser-codec'), () => ({
  browserCodec: {
    decode: vi.fn(),
    decodeVector: vi.fn(),
    encode: vi.fn(),
    release: vi.fn<() => void>(),
  },
}));

vi.mock(import('./browser-pictures'), () => ({ openBrowserPictures: vi.fn() }));

vi.mock(import('./upload'), () => ({ uploadPicture: vi.fn() }));

vi.mock(import('./prepare-picture'), async (original) => ({
  ...(await original()),
  preparePicture: vi.fn(),
}));

const size = { width: 400, height: 200 };
const ready: PreparedPicture = { blob: file, size, shown: size };
const save = vi.fn<PictureStorage['save']>();

beforeEach(() => {
  const end = prepareBoard();
  save.mockResolvedValue();
  // As in the browser, one that is closed stores nothing any more.
  vi.mocked(openBrowserPictures).mockImplementation(() => {
    let isClosed = false;
    return Promise.resolve({
      ...noPictureStorage,
      save: (picture) => (isClosed ? Promise.reject(new Error('closed')) : save(picture)),
      close: () => {
        isClosed = true;
      },
    });
  });
  return end;
});

it('OBJ-07: with the board left while two files are prepared should keep both for the next visit', async () => {
  const [first, second] = [
    Promise.withResolvers<PreparedPicture>(),
    Promise.withResolvers<PreparedPicture>(),
  ];
  vi.mocked(preparePicture).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  now.unnamedBy = 'round';
  const pictures = await open();
  const adding = pictures.add([file, file], null);

  pictures.close();
  first.resolve(ready);
  second.resolve(ready);
  await adding;

  expect(save.mock.calls.map(([{ target }]) => target)).toEqual([
    expect.objectContaining({ type: 'new', unnamedBy: 'round' }),
    expect.objectContaining({ type: 'new', unnamedBy: 'round' }),
  ]);
  expect(uploadPicture).not.toHaveBeenCalled();
  expect(storageFailed).not.toHaveBeenCalled();
});

it('OBJ-07: with the board left while the browser stores a file should store it once more', async () => {
  // Closing gives up the wait for a lock, and nothing answers then.
  save.mockReturnValueOnce(Promise.withResolvers<undefined>().promise);
  const pictures = await open();
  const adding = pictures.add([file], null);
  await vi.waitFor(() => {
    expect(save).toHaveBeenCalledOnce();
  });

  pictures.close();
  await adding;

  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
});

it('ZUG-03: with the person signed out while a file is prepared should keep nothing of it', async () => {
  const prepared = Promise.withResolvers<PreparedPicture>();
  vi.mocked(preparePicture).mockReturnValue(prepared.promise);
  const pictures = await open();
  const adding = pictures.add([file], null);

  pictures.close();
  forgetMemory();
  prepared.resolve(ready);
  await adding;

  expect(save).not.toHaveBeenCalled();
});

it('OBJ-07: with a file that is not stored yet should ask before the page closes', async () => {
  const prepared = Promise.withResolvers<PreparedPicture>();
  vi.mocked(preparePicture).mockReturnValue(prepared.promise);
  const pictures = await open();
  const adding = pictures.add([file], null);

  const before = wouldAsk();
  prepared.resolve(ready);
  await adding;
  await done(pictures);

  expect([before, wouldAsk()]).toEqual([true, false]);
});
