import type { BoardObject, Id, ObjectOf, StoredImage } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { ApiError, requestFile } from '../api/request';
import type { Desk } from '../board/desk';
import { boardObject, FakeEngine } from '../board/test-support';
import type { SessionState } from '../connection/board-session';
import { newId } from '../connection/test-support';
import { openBrowserPictures } from './browser-pictures';
import { chooseFiles } from './choose-files';
import { PictureError, preparePicture } from './prepare-picture';
import { uploadPicture } from './upload';
import { usePictures, type Pictures } from './use-pictures';
import { noPictureStorage } from './waiting-picture';

vi.mock('../api/request', { spy: true });
vi.mock(import('./browser-codec'), () => ({ browserCodec: {} }) as never);
vi.mock(import('./browser-pictures'), () => ({ openBrowserPictures: vi.fn() }));
vi.mock(import('./choose-files'), () => ({ chooseFiles: vi.fn() }));
vi.mock(import('./upload'), () => ({ uploadPicture: vi.fn() }) as never);
vi.mock(import('./prepare-picture'), async (original) => ({
  ...(await original()),
  preparePicture: vi.fn(),
}));

const file = new Blob(['x']);
const box = { x: 0, y: 0, width: 400, height: 200 };
const refused = vi.fn();
const storageFailed = vi.fn();
const missing = vi.fn();
const perform = vi.fn<Desk['perform']>();
const preview = vi.fn<Desk['preview']>();
const isWaitingFor = vi.fn<(media: Id) => boolean>();

let scope: EffectScope;
let objects: Map<Id, BoardObject>;
let engine: FakeEngine;
let session: ReturnType<typeof shallowRef<SessionState | null>>;
let desk: Desk;

beforeEach(() => {
  vi.resetAllMocks();
  scope = effectScope();
  objects = new Map();
  engine = new FakeEngine({ onIntent: () => undefined, onState: () => undefined });
  engine.freePlace.mockReturnValue({ x: 1000, y: 0 });
  session = shallowRef<SessionState | null>(connected('edit'));
  desk = {
    engine,
    engineState: engine.state,
    session: {
      view: { size: 0, get: (id: Id) => objects.get(id), ids: () => objects.keys() },
      isWaitingFor,
    },
    perform,
    preview,
  } as unknown as Desk;
  isWaitingFor.mockReturnValue(false);
  vi.mocked(openBrowserPictures).mockResolvedValue(noPictureStorage);
  vi.mocked(preparePicture).mockResolvedValue({
    blob: file,
    size: { width: 400, height: 200 },
    shown: { width: 400, height: 200 },
  });
  vi.mocked(uploadPicture).mockImplementation((_board, id) =>
    Promise.resolve<StoredImage>({ id, width: 400, height: 200 }),
  );
  return () => {
    scope.stop();
    vi.unstubAllGlobals();
  };
});

function connected(right: 'edit' | 'view', type = 'live'): SessionState {
  return { right, connection: { type } } as unknown as SessionState;
}

async function open(): Promise<Pictures> {
  const pictures = scope.run(() =>
    usePictures({
      board: newId(),
      person: newId(),
      canvasSize: shallowRef({ width: 1200, height: 800 }),
      sessionState: session as Parameters<typeof usePictures>[0]['sessionState'],
      refused,
      storageFailed,
      missing,
      askAgain: () => Promise.resolve(),
    }),
  );
  if (pictures === undefined) throw new Error('The scope is closed');
  await pictures.begin(desk);
  return pictures;
}

const done = (pictures: Pictures) =>
  vi.waitFor(() => {
    expect(pictures.uploads.value).toEqual([]);
  });

it('OBJ-07: with a picture added should put it on the board once the server has it', async () => {
  const uploaded = Promise.withResolvers<StoredImage>();
  vi.mocked(uploadPicture).mockReturnValue(uploaded.promise);
  const pictures = await open();

  await pictures.add([file], { x: 0, y: 0 });

  expect(preview.mock.lastCall?.[1]).toHaveLength(1);
  expect(perform).not.toHaveBeenCalled();
  uploaded.resolve({ id: newId(), width: 400, height: 200 });
  await done(pictures);
  expect(perform.mock.calls[0]?.[0]).toMatchObject([{ op: 'create', kind: 'image' }]);
  expect(preview.mock.lastCall?.[1]).toEqual([]);
});

it('with something selected in the meantime should leave the selection alone', async () => {
  desk = { ...desk, engineState: { ...engine.state, selection: ['other'] } } as unknown as Desk;
  const pictures = await open();

  await pictures.add([file], null);
  await done(pictures);

  expect(perform.mock.lastCall?.[1]).toBeUndefined();
});

it('with two pictures should not lay one over the other', async () => {
  const pictures = await open();

  await pictures.add([file, file], { x: 0, y: 0 });
  await done(pictures);

  const [first, second] = perform.mock.calls.map(
    ([operations]) => (operations[0] as unknown as { props: { x: number; width: number } }).props,
  );
  expect(second?.x).toBeGreaterThanOrEqual((first?.x ?? 0) + (first?.width ?? 0));
});

it('OBJ-07 AK1: with a picture on free space should bring it into view', async () => {
  const pictures = await open();

  await pictures.add([file], null);

  const [box] = engine.camera.ensureVisible.mock.lastCall ?? [];
  expect(box).toMatchObject({ x: expect.any(Number) as number, width: 400, height: 200 });
});

it('with one of several files refused should say why and go on with the others', async () => {
  vi.mocked(preparePicture).mockRejectedValueOnce(new PictureError('too_large'));
  const pictures = await open();

  await pictures.add([file, file], null);
  await done(pictures);

  expect(refused).toHaveBeenCalledExactlyOnceWith('too_large');
  expect(perform).toHaveBeenCalledOnce();
  expect(pictures.preparing.value).toBe(0);
});

it('with an unknown failure should call the file unreadable', async () => {
  vi.mocked(preparePicture).mockRejectedValueOnce(new Error('out of memory'));
  const pictures = await open();

  await pictures.add([file], null);

  expect(refused).toHaveBeenCalledWith('unreadable');
});

it('OBJ-07 AK1: with the upload still running should show the picture where it will stay', async () => {
  const uploaded = Promise.withResolvers<StoredImage>();
  vi.mocked(uploadPicture).mockReturnValue(uploaded.promise);
  const pictures = await open();

  await pictures.add([file], { x: 500, y: 300 });
  const [, [waiting] = []] = preview.mock.lastCall ?? [];
  uploaded.resolve({ id: newId(), width: 400, height: 200 });
  await done(pictures);

  const box = { x: 300, y: 200, width: 400, height: 200 };
  expect(waiting).toMatchObject({ kind: 'image', props: box });
  expect(perform.mock.lastCall?.[0][0]).toMatchObject({ object: waiting?.id, props: box });
});

it('ZUG-10: with the right to view should not add anything', async () => {
  session.value = connected('view');
  const pictures = await open();

  await pictures.add([file], null);

  expect(pictures.mayAdd.value).toBe(false);
  expect(preparePicture).not.toHaveBeenCalled();
});

it('ZUG-10: with the right taken away during the upload should keep the picture for the person', async () => {
  const uploaded = Promise.withResolvers<StoredImage>();
  vi.mocked(uploadPicture).mockReturnValue(uploaded.promise);
  const pictures = await open();
  await pictures.add([file], null);

  session.value = connected('view');
  uploaded.resolve({ id: newId(), width: 400, height: 200 });

  await vi.waitFor(() => {
    expect(pictures.uploads.value[0]?.status).toBe('failed');
  });
  expect(perform).not.toHaveBeenCalled();
});

it('with a failed picture should send it again when the person wants it', async () => {
  vi.mocked(uploadPicture).mockRejectedValueOnce(new ApiError('forbidden'));
  const pictures = await open();
  await pictures.add([file], null);
  await vi.waitFor(() => {
    expect(pictures.uploads.value[0]?.status).toBe('failed');
  });

  pictures.retry();
  await done(pictures);

  expect(perform).toHaveBeenCalledOnce();
});

it('with a failed picture discarded should forget it', async () => {
  vi.mocked(uploadPicture).mockRejectedValueOnce(new ApiError('forbidden'));
  const pictures = await open();
  await pictures.add([file], null);
  await vi.waitFor(() => {
    expect(pictures.uploads.value[0]?.status).toBe('failed');
  });

  pictures.discard();

  expect(pictures.uploads.value).toEqual([]);
  expect(perform).not.toHaveBeenCalled();
});

it('with the connection back should go on with what waits', async () => {
  vi.mocked(uploadPicture).mockRejectedValueOnce(new ApiError('offline'));
  const pictures = await open();
  await pictures.add([file], null);
  await vi.waitFor(() => {
    expect(pictures.uploads.value[0]?.status).toBe('waiting');
  });
  session.value = connected('edit', 'reconnecting');
  await nextTick();

  session.value = connected('edit');
  await done(pictures);

  expect(perform).toHaveBeenCalledOnce();
});

it('OBJ-07 AK2: with another picture chosen should replace the content and keep the frame', async () => {
  const image = boardObject('image', { width: 300, height: 300 }, { id: newId() });
  objects.set(image.id, image);
  vi.mocked(chooseFiles).mockImplementation((_isSeveral, use) => {
    use([file as File]);
  });
  const pictures = await open();

  pictures.replace(image as ObjectOf<'image'>);

  await vi.waitFor(() => {
    expect(perform).toHaveBeenCalledOnce();
  });
  const [operation] = perform.mock.lastCall?.[0] ?? [];
  expect(operation).toMatchObject({ op: 'set', object: image.id });
  expect(operation).not.toHaveProperty('props.width');
  // Neither place nor height either, nor anything else that says where it is.
  const changed = operation?.op === 'set' ? Object.keys(operation.props) : [];
  expect(changed.toSorted()).toEqual(['alternative', 'crop', 'media', 'natural']);
});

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

  const isSent = await pictures.sendAgain({ media, object: 'object', box });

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
  const isSent = await pictures.sendAgain({ media, object: 'object', box });

  expect(isSent).toBe(true);
  expect(remove).not.toHaveBeenCalled();
});

it('OBJ-07: with another tab still busy with a picture should send a lost one again all the same', async () => {
  const load = () => new Promise<void>(() => undefined);
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, load });
  isWaitingFor.mockReturnValue(true);
  const pictures = await open();
  await pictures.add([file], null);
  await done(pictures);
  const media = vi.mocked(uploadPicture).mock.lastCall?.[1] ?? '';

  void pictures.sendAgain({ media, object: 'object', box });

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
  const load = () => new Promise<void>(() => undefined);
  vi.mocked(openBrowserPictures).mockResolvedValue({ ...noPictureStorage, load });
  const pictures = await open();

  const isSent = await pictures.sendAgain({ media: newId(), object: 'object', box });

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
  vi.mocked(chooseFiles).mockImplementation((_isSeveral, use) => {
    use([]);
  });
  const pictures = await open();

  pictures.replace(boardObject('image') as ObjectOf<'image'>);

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

/** Looks at a picture of the board, and answers how to count the requests for it. */
async function lookAt(pictures: Pictures, media: Id): Promise<() => number> {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn((blob: Blob) => Promise.resolve(blob)),
  );
  vi.mocked(requestFile).mockResolvedValue(file);
  await pictures.load(media);
  return () => vi.mocked(requestFile).mock.calls.length;
}

it('with other objects changed should not ask for a picture again', async () => {
  const image = boardObject('image', { media: newId() }) as ObjectOf<'image'>;
  objects.set(image.id, image);
  const pictures = await open();
  const requests = await lookAt(pictures, image.props.media);

  pictures.changed(new Set([image.id]));
  await pictures.load(image.props.media);

  expect(requests()).toBe(1);
});

it('WRK-13 AK2: with a picture hidden from the person or deleted should no longer keep it', async () => {
  const image = boardObject('image', { media: newId() }) as ObjectOf<'image'>;
  objects.set(image.id, image);
  const pictures = await open();
  const requests = await lookAt(pictures, image.props.media);

  objects.delete(image.id);
  pictures.changed(new Set([image.id]));
  await pictures.load(image.props.media);

  expect(requests()).toBe(2);
});

it.each(['signed_out', 'no_access'])(
  'ZUG-03 AK1, ZUG-10 AK3: with the connection ended by "%s" should no longer keep pictures',
  async (reason) => {
    const image = boardObject('image', { media: newId() }) as ObjectOf<'image'>;
    objects.set(image.id, image);
    const pictures = await open();
    const requests = await lookAt(pictures, image.props.media);

    session.value = { right: 'edit', connection: { type: 'ended', reason } } as SessionState;
    await nextTick();
    await pictures.load(image.props.media);

    expect(requests()).toBe(2);
  },
);

it('with the board left before the storage is open should close it again', async () => {
  const close = vi.fn();
  const opening = Promise.withResolvers<typeof noPictureStorage>();
  vi.mocked(openBrowserPictures).mockReturnValue(opening.promise);
  const beginning = open();
  scope.stop();
  opening.resolve({ ...noPictureStorage, close });

  (await beginning).close();

  expect(close).toHaveBeenCalledOnce();
});
