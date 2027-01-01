import type { StoredImage } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { ApiError } from '../api/request';
import { boardObject } from '../board/test-support';
import { newId } from '../connection/test-support';
import { openBrowserPictures } from './browser-pictures';
import { chooseFiles } from './choose-files';
import { PictureError, preparePicture } from './prepare-picture';
import { uploadPicture } from './upload';
import { noPictureStorage } from './waiting-picture';
import {
  file,
  refused,
  perform,
  preview,
  objects,
  engine,
  session,
  prepareBoard,
  selectOther,
  connected,
  asImage,
  createdPicture,
  open,
  done,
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
  selectOther();
  const pictures = await open();

  await pictures.add([file], null);
  await done(pictures);

  expect(perform.mock.lastCall?.[1]).toBeUndefined();
});

it('with two pictures should not lay one over the other', async () => {
  const pictures = await open();

  await pictures.add([file, file], { x: 0, y: 0 });
  await done(pictures);

  const [first, second] = perform.mock.calls.map(([operations]) => createdPicture(operations[0]));
  expect(second?.x).toBeGreaterThanOrEqual((first?.x ?? 0) + (first?.width ?? 0));
});

it('OBJ-07 AK1: with a picture on free space should bring it into view', async () => {
  const pictures = await open();

  await pictures.add([file], null);

  const [box] = engine.camera.ensureVisible.mock.lastCall ?? [];
  const anyNumber: unknown = expect.any(Number);
  expect(box).toMatchObject({ x: anyNumber, width: 400, height: 200 });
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
  session.value = connected('edit', { type: 'waiting' });
  await nextTick();

  session.value = connected('edit');
  await done(pictures);

  expect(perform).toHaveBeenCalledOnce();
});

const signedOut = { type: 'ended', reason: 'signed_out' } as const;

it('ZUG-03 AK2: with the session over should stop sending until the person is back', async () => {
  vi.useFakeTimers();
  vi.mocked(uploadPicture).mockImplementationOnce(
    (_board, _media, _blob, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new ApiError('offline'));
        });
      }),
  );
  const pictures = await open();
  await pictures.add([file], null);
  await vi.advanceTimersByTimeAsync(0);

  session.value = connected('edit', signedOut);
  await vi.advanceTimersByTimeAsync(60_000);
  const whileAway = [vi.mocked(uploadPicture).mock.calls.length, pictures.uploads.value[0]?.status];
  session.value = connected('edit');
  await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();

  expect(whileAway).toEqual([1, 'waiting']);
  expect(pictures.uploads.value).toEqual([]);
  expect(perform).toHaveBeenCalledOnce();
});

it('ZUG-03 AK2: with a server that knows the session is over first should not ask it again and again', async () => {
  vi.useFakeTimers();
  vi.mocked(uploadPicture).mockRejectedValue(new ApiError('signed_out'));
  const pictures = await open();
  await pictures.add([file], null);
  await vi.advanceTimersByTimeAsync(0);

  session.value = connected('edit', signedOut);
  await vi.advanceTimersByTimeAsync(60_000);
  vi.useRealTimers();

  expect(uploadPicture).toHaveBeenCalledOnce();
  expect(pictures.uploads.value[0]?.status).toBe('waiting');
});

it('ZUG-03 AK2: with the session over before the queue has begun should send nothing', async () => {
  vi.mocked(openBrowserPictures).mockImplementationOnce(async () => {
    session.value = connected('edit', signedOut);
    await nextTick();
    return noPictureStorage;
  });
  const pictures = await open();

  await pictures.add([file], null);
  await nextTick();

  expect(uploadPicture).not.toHaveBeenCalled();
  expect(pictures.uploads.value[0]?.status).toBe('waiting');
});

it('OBJ-07 AK2: with another picture chosen should replace the content and keep the frame', async () => {
  const image = boardObject('image', { width: 300, height: 300 }, { id: newId() });
  objects.set(image.id, image);
  vi.mocked(chooseFiles).mockImplementation((_several, use) => {
    use([file]);
  });
  const pictures = await open();

  pictures.replace(asImage(image));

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
