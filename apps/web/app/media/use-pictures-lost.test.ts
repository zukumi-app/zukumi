import type { StoredImage } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import { openBrowserPictures } from './browser-pictures';
import { chooseFiles } from './choose-files';
import { preparePicture } from './prepare-picture';
import { uploadPicture } from './upload';
import { noPictureStorage } from './waiting-picture';
import {
  file,
  frame,
  storageFailed,
  perform,
  isWaitingFor,
  now,
  scope,
  objects,
  session,
  prepareBoard,
  connected,
  asImage,
  open,
  done,
  lookAt,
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

vi.mock(import('./choose-files'), () => ({ chooseFiles: vi.fn<() => void>() }));

vi.mock(import('./upload'), () => ({ uploadPicture: vi.fn() }));

vi.mock(import('./prepare-picture'), async (original) => ({
  ...(await original()),
  preparePicture: vi.fn(),
}));

beforeEach(prepareBoard);

it('OBJ-07: with a picture an earlier visit has put there should not add it twice', async () => {
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();

  await pictures.add([file], null);
  await done(pictures);

  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-07: with a picture missing on the server should send it again until the board has it', async () => {
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';
  isWaitingFor.mockReturnValue(false);

  const isSent = await pictures.sendAgain({ media, object: 'object', box: frame });

  await done(pictures);
  expect(isSent).toBe(true);
  expect(uploadPicture).toHaveBeenCalledTimes(2);
  expect(perform.mock.lastCall?.[0]).toMatchObject([{ op: 'create', object: 'object' }]);
});

it('OBJ-07: with a change refused because the server has lost the picture should not forget it before it is sent again', async () => {
  const remove = vi.fn(() => Promise.resolve());
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, remove });
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';
  isWaitingFor.mockReturnValue(false);

  session.value = connected('edit');
  const isSent = await pictures.sendAgain({ media, object: 'object', box: frame });

  expect(isSent).toBe(true);
  expect(remove).not.toHaveBeenCalled();
});

it.each([
  ['stored', true, 1],
  ['impossible to store', false, 0],
] as const)(
  'OBJ-07: with the change that brings an object back %s should forget only what is safe',
  async (_case, isPossible, times) => {
    const remember = vi.fn<typeof noPictureStorage.remember>(() => Promise.resolve());
    vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, remember });
    const pictures = await open();
    await pictures.add([file], null);
    await done(pictures);
    const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';
    now.canStore = isPossible;

    await pictures.sendAgain({ media, object: 'object', box: frame });
    await done(pictures);
    await new Promise<void>((resolve) => {
      setTimeout(resolve);
    });

    const forgotten = remember.mock.calls.filter(([, targets]) => targets.length === 0);
    expect(forgotten).toHaveLength(times);
  },
);

it('OBJ-07: with another tab still busy with a picture should send a lost one again all the same', async () => {
  const busy = Promise.withResolvers<undefined>();
  const load = () => busy.promise;
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, load });
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';

  void pictures.sendAgain({ media, object: 'object', box: frame });

  await vi.waitFor(() => {
    expect(uploadPicture).toHaveBeenCalledTimes(2);
  });
});

it('OBJ-07: with a duplicated picture the server has lost should bring both objects back', async () => {
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';
  const box = frame;
  const copyBox = { ...box, x: 500 };

  await Promise.all([
    pictures.sendAgain({ media, object: 'object', box }),
    pictures.sendAgain({ media, object: 'copy', box: copyBox }),
  ]);
  await done(pictures);

  expect(perform.mock.calls.map(([operations]) => operations)).toMatchObject([
    [{ op: 'create', object: 'object', props: { ...box, media } }],
    [{ op: 'create', object: 'copy', props: { ...copyBox, media } }],
  ]);
});

it('OBJ-07: with another tab still busy with a picture should say all the same that a lost one is gone', async () => {
  const busy = Promise.withResolvers<undefined>();
  const load = () => busy.promise;
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, load });
  const pictures = await open();

  const isSent = await pictures.sendAgain({ media: newId(), object: 'object', box: frame });

  expect(isSent).toBe(false);
});

it('with the picture confirmed on the board should forget it here', async () => {
  const remove = vi.fn(() => Promise.resolve());
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, remove });
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);

  session.value = connected('edit');
  await nextTick();

  expect(remove).toHaveBeenCalledOnce();
});

it('with the dialog closed without a file should change nothing', async () => {
  vi.mocked(chooseFiles).mockImplementation((_several, use) => {
    use([]);
  });
  const pictures = await open();

  pictures.replace(asImage(boardObject('image')));

  expect(preparePicture).not.toHaveBeenCalled();
});

it('with a browser that stores nothing should say so and still send pictures', async () => {
  vi.mocked(openBrowserPictures).mockRejectedValue(new Error('denied'));
  const pictures = await open();

  await pictures.add([file], null);
  await done(pictures);

  expect(storageFailed).toHaveBeenCalledOnce();
  expect(perform).toHaveBeenCalledOnce();
});

it('with other objects changed should not ask for a picture again', async () => {
  const image = asImage(boardObject('image', { media: newId() }));
  objects.set(image.id, image);
  const pictures = await open();
  const requests = await lookAt(pictures, image.props.media);

  pictures.changed(new Set([image.id]));
  await pictures.load(image.props.media);

  expect(requests()).toBe(1);
});

it('WRK-13 AK2: with a picture hidden from the person or deleted should no longer keep it', async () => {
  const image = asImage(boardObject('image', { media: newId() }));
  objects.set(image.id, image);
  const pictures = await open();
  const requests = await lookAt(pictures, image.props.media);

  objects.delete(image.id);
  pictures.changed(new Set([image.id]));
  await pictures.load(image.props.media);

  expect(requests()).toBe(2);
});

it.each(['signed_out', 'no_access'] as const)(
  'ZUG-03 AK1, ZUG-10 AK3: with the connection ended by "%s" should no longer keep pictures',
  async (reason) => {
    const image = asImage(boardObject('image', { media: newId() }));
    objects.set(image.id, image);
    const pictures = await open();
    const requests = await lookAt(pictures, image.props.media);

    session.value = connected('edit', { type: 'ended', reason });
    await nextTick();
    await pictures.load(image.props.media);

    expect(requests()).toBe(2);
  },
);

it('with the board left before the storage is open should close it again', async () => {
  const close = vi.fn<() => void>();
  const opening = Promise.withResolvers<typeof noPictureStorage>();
  vi.mocked(openBrowserPictures).mockReturnValue(opening.promise);
  const beginning = open();
  scope.stop();
  opening.resolve({ ...noPictureStorage, close });

  (await beginning).close();

  expect(close).toHaveBeenCalledOnce();
});

it('WRK-04 AK15: with a picture added during a round without names should name the round however late it arrives', async () => {
  const uploaded = Promise.withResolvers<StoredImage>();
  vi.mocked(uploadPicture).mockReturnValue(uploaded.promise);
  now.unnamedBy = 'round';
  const pictures = await open();
  const adding = pictures.add([file], null);

  now.unnamedBy = undefined;
  await adding;
  uploaded.resolve({ id: newId(), width: 400, height: 200 });
  await done(pictures);

  expect(perform.mock.lastCall?.[3]).toBe('round');
});

it('WRK-04 AK15: with a picture replaced during a round without names should name the round however late it arrives', async () => {
  const image = asImage(boardObject('image', frame));
  objects.set(image.id, image);
  now.unnamedBy = 'round';
  const pictures = await open();
  pictures.replace(image);
  vi.mocked(chooseFiles).mock.lastCall?.[1]([file]);

  now.unnamedBy = undefined;
  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });

  expect(perform.mock.lastCall?.[3]).toBe('round');
});

it('WRK-04 AK15: with a picture sent again for a change without a name should name its round', async () => {
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';
  isWaitingFor.mockReturnValue(false);

  await pictures.sendAgain({ media, object: 'object', box: frame, unnamedBy: 'round' });
  await done(pictures);

  expect(perform.mock.lastCall?.[3]).toBe('round');
});

it('OBJ-07 AK2: with a picture replaced already on an earlier visit should leave alone what was done to it since', async () => {
  const image = asImage(boardObject('image', { ...frame, alternative: 'A wall' }));
  vi.mocked(uploadPicture).mockImplementation((_board, id) => {
    objects.set(image.id, { ...image, props: { ...image.props, media: id } });
    return Promise.resolve({ id, width: 400, height: 200 });
  });
  objects.set(image.id, image);
  const pictures = await open();
  pictures.replace(image);

  vi.mocked(chooseFiles).mock.lastCall?.[1]([file]);
  await vi.waitFor(() => {
    expect(uploadPicture).toHaveBeenCalledOnce();
  });
  await done(pictures);

  expect(perform).not.toHaveBeenCalled();
});

it('OBJ-07: with a cropped picture sent again should not show what was cropped away', async () => {
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';
  isWaitingFor.mockReturnValue(false);
  const kept = { crop: { x: 0, y: 0, width: 0.5, height: 1 }, alternative: 'A wall', rotation: 90 };
  const { props } = asImage(boardObject('image', { ...frame, ...kept, parent: 'gone' }));

  await pictures.sendAgain({ media, object: 'object', box: frame, props });
  await done(pictures);

  const [again] = perform.mock.lastCall?.[0] ?? [];
  expect(again).toMatchObject({
    op: 'create',
    props: { ...kept, order: props.order, parent: null },
  });
});

it('ZUS-04 AK3: with a picture given up while it is sent once more should not put it on the board', async () => {
  const uploaded = Promise.withResolvers<StoredImage>();
  vi.mocked(uploadPicture).mockReturnValue(uploaded.promise);
  const remove = vi.fn(() => Promise.resolve());
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, remove });
  const pictures = await open();
  await pictures.add([file], null);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';

  pictures.forget([media]);
  uploaded.resolve({ id: media, width: 400, height: 200 });
  await done(pictures);
  await nextTick();

  expect(perform).not.toHaveBeenCalled();
  expect(remove).toHaveBeenCalledExactlyOnceWith(media);
});
