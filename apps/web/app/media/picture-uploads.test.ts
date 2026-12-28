import type { Id } from '@zukumi/model';
import type { StoredImage } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError, type FailureCode } from '../api/request';
import { PictureUploads, type PictureUpload, type UploadPorts } from './picture-uploads';
import type { WaitingPicture } from './waiting-picture';

const storage = {
  load: vi.fn<UploadPorts['storage']['load']>(),
  save: vi.fn<UploadPorts['storage']['save']>(),
  has: vi.fn<UploadPorts['storage']['has']>(),
  remember: vi.fn<UploadPorts['storage']['remember']>(),
  remove: vi.fn<UploadPorts['storage']['remove']>(),
  close: vi.fn<UploadPorts['storage']['close']>(),
};
const send = vi.fn<UploadPorts['send']>();
const place = vi.fn<UploadPorts['place']>();
const storageFailed = vi.fn<UploadPorts['storageFailed']>();
let shown: readonly PictureUpload[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  shown = [];
  storage.load.mockResolvedValue();
  storage.save.mockResolvedValue();
  storage.has.mockResolvedValue(false);
  storage.remember.mockResolvedValue();
  storage.remove.mockResolvedValue();
  send.mockImplementation(({ media }) => Promise.resolve(storedAs(media)));
  place.mockReturnValue({ isKept: Promise.resolve(true) });
  return () => {
    vi.useRealTimers();
  };
});

const storedAs = (id: Id): StoredImage => ({ id, width: 4, height: 2 });

const box = { x: 0, y: 0, width: 4, height: 2 };

function picture(media: Id): WaitingPicture {
  return {
    media,
    blob: new Blob(['x']),
    size: { width: 4, height: 2 },
    target: { type: 'new', object: `object-${media}`, box },
    addedAt: 0,
  };
}

function open(): PictureUploads {
  return new PictureUploads({
    storage,
    send,
    place,
    storageFailed,
    changed: (uploads) => {
      shown = uploads;
    },
  });
}

/** Lets everything happen that does not need any time. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const failWith = (code: FailureCode) => send.mockRejectedValueOnce(new ApiError(code));

it('OBJ-07 AK1: with a sent picture should put it on the board and forget it once that is confirmed', async () => {
  const first = picture('a');
  const uploads = open();
  await uploads.add(first);
  await settle();
  uploads.settle(() => true);
  const removedBefore = storage.remove.mock.calls.length;

  uploads.settle(() => false);

  expect(storage.save).toHaveBeenCalledExactlyOnceWith(first);
  expect(place).toHaveBeenCalledExactlyOnceWith(first, storedAs('a'), []);
  expect(removedBefore).toBe(0);
  expect(storage.remove).toHaveBeenCalledExactlyOnceWith('a');
  expect(shown).toEqual([]);
});

it('OBJ-07 AK1: with a picture the server has lost should send it again for the object that needs it', async () => {
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();

  const isSent = await uploads.sendAgain({ media: 'a', object: 'adopted', box });
  await settle();

  expect(isSent).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
  expect(place.mock.lastCall?.[0].target).toMatchObject({ type: 'new', object: 'adopted' });
  expect(storage.remove).not.toHaveBeenCalled();
});

it('with a picture refused twice should give up', async () => {
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();
  await uploads.sendAgain({ media: 'a', object: 'object-a', box });
  await settle();

  const isSent = await uploads.sendAgain({ media: 'a', object: 'object-a', box });

  expect(isSent).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});

it('with a picture an earlier visit has left should not send it twice', async () => {
  send.mockImplementation(
    () =>
      new Promise(() => {
        // Never settles.
      }),
  );
  const uploads = open();
  await uploads.add(picture('a'));

  const isSent = await uploads.sendAgain({ media: 'a', object: 'object-a', box });

  expect(isSent).toBe(true);
  expect(shown).toHaveLength(1);
  expect(send).toHaveBeenCalledOnce();
});

it('OBJ-07: with two objects refused for the same lost picture should send it once and bring both back', async () => {
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();
  const moved = { ...box, x: 100 };

  const sent = await Promise.all([
    uploads.sendAgain({ media: 'a', object: 'object-a', box }),
    uploads.sendAgain({ media: 'a', object: 'copy', box: moved }),
  ]);
  await settle();

  expect(sent).toEqual([true, true]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(place.mock.lastCall?.[2]).toEqual([
    { type: 'new', object: 'object-a', box },
    { type: 'new', object: 'copy', box: moved },
  ]);
});

it('OBJ-07: with a second object refused only later should bring back that one alone', async () => {
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();
  await uploads.sendAgain({ media: 'a', object: 'object-a', box });
  await settle();

  const isSent = await uploads.sendAgain({ media: 'a', object: 'copy', box: null });
  await settle();

  expect(isSent).toBe(true);
  expect(place.mock.lastCall?.[2]).toEqual([{ type: 'replace', object: 'copy' }]);
});

/** Keeps what is saved, also for the next visit. */
function keepPictures(): void {
  const kept = new Map<Id, WaitingPicture>();
  storage.save.mockImplementation((saved) => {
    kept.set(saved.media, saved);
    return Promise.resolve();
  });
  storage.remember.mockImplementation((media, refused) => {
    const saved = kept.get(media);
    if (saved !== undefined) kept.set(media, { ...saved, refused });
    return Promise.resolve();
  });
  storage.load.mockImplementation((found) => {
    for (const saved of kept.values()) found(saved);
    return Promise.resolve();
  });
}

it('OBJ-07: with the page closed while a lost picture is sent again should bring every object back on the next visit', async () => {
  keepPictures();
  const [before, moved] = [open(), { ...box, x: 100 }];
  await before.add(picture('a'));
  await settle();
  send.mockImplementationOnce(
    () =>
      new Promise(() => {
        // Never settles.
      }),
  );
  await before.sendAgain({ media: 'a', object: 'object-a', box });
  await before.sendAgain({ media: 'a', object: 'copy', box: moved });
  before.stop();
  const placedBefore = place.mock.calls.length;

  await open().start();
  await settle();

  expect(placedBefore).toBe(1);
  expect(place).toHaveBeenCalledTimes(2);
  expect(place.mock.lastCall?.[2]).toEqual([
    { type: 'new', object: 'object-a', box },
    { type: 'new', object: 'copy', box: moved },
  ]);
});

it('OBJ-07: with every object back but not confirmed should not bring them back again on the next visit', async () => {
  keepPictures();
  const before = open();
  await before.add(picture('a'));
  await settle();
  await before.sendAgain({ media: 'a', object: 'copy', box });
  await settle();
  before.stop();

  await open().start();
  await settle();

  expect(place).toHaveBeenCalledTimes(3);
  expect(place.mock.lastCall?.[2]).toEqual([]);
});

it.each([
  [
    'not stored yet',
    () =>
      new Promise<boolean>(() => {
        // Never settles.
      }),
  ],
  ['impossible to store', () => Promise.resolve(false)],
])(
  'OBJ-07: with the changes that bring an object back %s should still know the object on the next visit',
  async (_case, isKept) => {
    keepPictures();
    const before = open();
    await before.add(picture('a'));
    await settle();
    place.mockReturnValueOnce({ isKept: isKept() });
    await before.sendAgain({ media: 'a', object: 'copy', box });
    await settle();
    before.stop();

    await open().start();
    await settle();

    expect(place.mock.lastCall?.[2]).toEqual([{ type: 'new', object: 'copy', box }]);
  },
);

it('OBJ-07: with an object refused before the picture is loaded should bring it back with those of the last visit', async () => {
  const earlier = { type: 'new' as const, object: 'object-a', box };
  let find: ((found: WaitingPicture) => void) | undefined;
  storage.has.mockResolvedValue(true);
  storage.load.mockImplementation((found) => {
    find = found;
    return Promise.resolve();
  });
  const uploads = open();
  await uploads.start();
  await uploads.sendAgain({ media: 'a', object: 'copy', box: null });

  find?.({ ...picture('a'), refused: [earlier] });
  await settle();

  const all = [earlier, { type: 'replace', object: 'copy' }];
  expect(storage.remember.mock.calls[0]).toEqual(['a', all]);
  expect(place.mock.lastCall?.[2]).toEqual(all);
});

it('with a picture that is not here any more should say so', async () => {
  expect(await open().sendAgain({ media: 'a', object: 'object-a', box })).toBe(false);
});

it('OBJ-07: with another tab taking care of the picture should not call it gone', async () => {
  storage.has.mockResolvedValue(true);

  expect(await open().sendAgain({ media: 'a', object: 'object-a', box })).toBe(true);
});

it('with a storage that cannot be read should say so and call the picture gone', async () => {
  storage.has.mockRejectedValue(new Error('closed'));

  const isSent = await open().sendAgain({ media: 'a', object: 'object-a', box });

  expect(isSent).toBe(false);
  expect(storageFailed).toHaveBeenCalledOnce();
});

it('OBJ-07 AK1: with bytes on their way should show how far they are', async () => {
  send.mockImplementation((_picture, { onProgress }) => {
    onProgress(0.4);
    return new Promise(() => {
      // Never settles.
    });
  });

  await open().add(picture('a'));

  expect(shown).toMatchObject([{ status: 'uploading', progress: 0.4 }]);
});

it('with several pictures should send one after the other', async () => {
  send.mockImplementation(
    () =>
      new Promise(() => {
        // Never settles.
      }),
  );
  const uploads = open();

  await uploads.add(picture('a'));
  await uploads.add(picture('b'));

  expect(send).toHaveBeenCalledOnce();
  expect(shown.map(({ status }) => status)).toEqual(['uploading', 'waiting']);
});

it('OBJ-07 AK1: with the connection back should send what was waiting', async () => {
  failWith('offline');
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();
  expect(shown).toMatchObject([{ status: 'waiting', problem: null }]);

  uploads.resume();
  await settle();

  expect(place).toHaveBeenCalledOnce();
});

it('with a busy server should try again by itself', async () => {
  failWith('rate_limited');
  await open().add(picture('a'));

  await vi.advanceTimersByTimeAsync(10_000);

  expect(place).toHaveBeenCalledOnce();
});

it('with a refused picture should keep it and go on with the next', async () => {
  failWith('quota_exceeded');
  const uploads = open();

  await uploads.add(picture('a'));
  await uploads.add(picture('b'));
  await settle();

  expect(shown).toMatchObject([
    { picture: { media: 'a' }, status: 'failed', problem: 'quota_exceeded' },
  ]);
  expect(place).toHaveBeenCalledExactlyOnceWith(picture('b'), storedAs('b'), []);
});

it('with a refused picture should send it again on request', async () => {
  failWith('internal_error');
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();

  uploads.retry('a');
  await settle();

  expect(shown).toEqual([]);
});

it('with a picture taken back should stop sending and forget it', async () => {
  let signal: AbortSignal | undefined;
  send.mockImplementation((_picture, options) => {
    signal = options.signal;
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        reject(new ApiError('offline'));
      });
    });
  });
  const uploads = open();
  await uploads.add(picture('a'));

  uploads.discard('a');
  await settle();

  expect(signal?.aborted).toBe(true);
  expect(shown).toEqual([]);
  expect(storage.remove).toHaveBeenCalledExactlyOnceWith('a');
});

it('with the right gone in the meantime should keep the picture', async () => {
  place.mockReturnValue(null);

  await open().add(picture('a'));
  await settle();

  expect(shown).toMatchObject([{ status: 'failed', problem: 'forbidden' }]);
  expect(storage.remove).not.toHaveBeenCalled();
});

it('with pictures left by an earlier visit should send them', async () => {
  storage.load.mockImplementation((found) => {
    found(picture('a'));
    return Promise.resolve();
  });

  void open().start();
  await settle();

  expect(place).toHaveBeenCalledOnce();
});

it('with a browser that stores nothing should say so and send the picture all the same', async () => {
  storage.save.mockRejectedValue(new Error('full'));

  await open().add(picture('a'));
  await settle();

  expect(storageFailed).toHaveBeenCalledOnce();
  expect(place).toHaveBeenCalledOnce();
});

it('with the board closed should leave the rest for the next visit', async () => {
  failWith('offline');
  const uploads = open();
  await uploads.add(picture('a'));
  await settle();

  uploads.stop();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(send).toHaveBeenCalledOnce();
  expect(storage.remove).not.toHaveBeenCalled();
  expect(storage.close).toHaveBeenCalledOnce();
});
