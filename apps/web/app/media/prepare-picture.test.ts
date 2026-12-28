import { limits } from '@zukumi/model';
import { expect, it, vi, type MockedObject } from 'vitest';
import { preparePicture, type PictureCodec, type Size } from './prepare-picture';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]);
const heic = Uint8Array.from([0, 0, 0, 16, ...new TextEncoder().encode('ftypheic')]);

/** Decodes every file to the given size. `bytesOf` tells how large it becomes when written. */
function codecFor(
  size: Size,
  bytesOf: (size: Size, type: string) => number = () => 100,
): MockedObject<PictureCodec<Size>> {
  return {
    decode: vi.fn<PictureCodec<Size>['decode']>(() => Promise.resolve(size)),
    decodeVector: vi.fn<PictureCodec<Size>['decodeVector']>(() => Promise.resolve(size)),
    encode: vi.fn<PictureCodec<Size>['encode']>((_picture, target, type) => {
      const blob = new Blob([], { type });
      Object.defineProperty(blob, 'size', { value: bytesOf(target, type) });
      return Promise.resolve(blob);
    }),
    release: vi.fn<PictureCodec<Size>['release']>(),
  };
}

it('OBJ-07 AK1: with a small picture should keep its size', async () => {
  const codec = codecFor({ width: 800, height: 600 });

  const { blob, shown } = await preparePicture(new Blob([png]), codec);

  expect(blob.type).toBe('image/png');
  expect(shown).toEqual({ width: 800, height: 600 });
  expect(codec.encode.mock.calls[0]?.[1]).toEqual({ width: 800, height: 600 });
});

it('OBJ-07 AK1: with a small picture should hand on nothing of the decoded one, so that it can be stored', async () => {
  const decoded = { width: 800, height: 600, source: 'released afterwards' };

  const { size, shown } = await preparePicture(new Blob([png]), codecFor(decoded));

  expect(size).toEqual({ width: 800, height: 600 });
  expect(shown).toEqual({ width: 800, height: 600 });
});

it('OBJ-07 AK1: with a large photo should shrink it to the longest side allowed', async () => {
  const codec = codecFor({ width: 8_192, height: 4_096 });

  const { blob, size } = await preparePicture(new Blob([jpeg]), codec);

  expect(blob.type).toBe('image/jpeg');
  expect(size).toEqual({ width: 4_096, height: 2_048 });
  expect(codec.encode.mock.calls[0]?.[1]).toEqual(size);
});

it('OBJ-07 AK5: with a vector picture should draw it large and show it as it asks', async () => {
  const codec = codecFor({ width: 24, height: 12 });

  const { shown } = await preparePicture(new Blob(['<svg width="24" height="12">']), codec);

  expect(codec.decode).not.toHaveBeenCalled();
  expect(codec.encode.mock.calls[0]?.[1]).toEqual({ width: 2_048, height: 1_024 });
  expect(shown).toEqual({ width: 24, height: 12 });
});

it.each([
  ['PNG', png],
  ['GIF', new TextEncoder().encode('GIF89a')],
  ['WebP', Uint8Array.from([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')])],
  ['AVIF', Uint8Array.from([0, 0, 0, 16, ...ascii('ftypavif')])],
])('OBJ-07 AK5: with a file in the format %s should take it as PNG', async (_format, bytes) => {
  const codec = codecFor({ width: 60, height: 40 });
  const file = new Blob([bytes]);

  const { blob, size } = await preparePicture(file, codec);

  expect(codec.decode).toHaveBeenCalledExactlyOnceWith(file);
  expect(blob.type).toBe('image/png');
  expect(size).toEqual({ width: 60, height: 40 });
});

it('with a picture too heavy as PNG should use a smaller format', async () => {
  const codec = codecFor({ width: 4_000, height: 4_000 }, (_size, type) =>
    type === 'image/png' ? limits.imageBytes + 1 : 100,
  );

  const { blob } = await preparePicture(new Blob([png]), codec);

  expect(blob.type).toBe('image/webp');
});

it('with a browser that only writes PNG should halve the picture', async () => {
  const codec = codecFor({ width: 4_000, height: 4_000 }, ({ width }) =>
    width > 2_048 ? limits.imageBytes + 1 : 100,
  );

  await preparePicture(new Blob([png]), codec);

  expect(codec.encode.mock.calls.at(-1)?.[1]).toEqual({ width: 2_048, height: 2_048 });
});

it.each([
  ['no picture', new Blob(['hello']), 'unsupported'],
  ['a damaged picture', new Blob([png]), 'unreadable'],
  ['HEIC in a browser that cannot read it', new Blob([heic]), 'unsupported'],
])('OBJ-07 AK6: with %s should say why', async (_case, file, code) => {
  const codec = codecFor({ width: 1, height: 1 });
  codec.decode.mockRejectedValue(new Error('no'));

  await expect(preparePicture(file, codec)).rejects.toMatchObject({ code });
});

it('with more pixels than allowed should refuse and free the memory', async () => {
  const size = { width: 10_000, height: 5_001 };
  const codec = codecFor(size);

  await expect(preparePicture(new Blob([jpeg]), codec)).rejects.toMatchObject({
    code: 'too_large',
  });
  expect(codec.release).toHaveBeenCalledExactlyOnceWith(size);
});
