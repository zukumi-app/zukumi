import { deflateSync } from 'node:zlib';
import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import {
  jpegSegment,
  pictures,
  pngChunk,
  withJpegSegments,
  withPngChunks,
  withWebpChunk,
} from './support/pictures.ts';
import { ProcessCleaner } from '../src/media/process-cleaner.ts';

Logger.overrideLogger(false);
const cleaner = new ProcessCleaner();
const secret = Buffer.from('GPS 51.3397 N 12.3731 E, camera of Mira');

async function cleaned(picture: Buffer): Promise<Buffer> {
  const result = await cleaner.clean(picture);
  if (!result.ok) throw new Error(`The picture was refused: ${result.code}`);
  return Buffer.from(result.image.bytes);
}

function pixelsOf(picture: Buffer): Promise<Buffer> {
  return sharp(picture).ensureAlpha().raw().toBuffer();
}

function plainPicture(background: string): Promise<Buffer> {
  return sharp({ create: { width: 24, height: 16, channels: 3, background } })
    .png()
    .toBuffer();
}

function pngHeader(width: number, height: number, ...rest: number[]): Buffer {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data.set(rest.length > 0 ? rest : [8, 6, 0, 0, 0], 8);
  return pngChunk('IHDR', data);
}

function png(...chunks: Buffer[]): Buffer {
  return Buffer.concat([pictures.png.subarray(0, 8), ...chunks]);
}

const pixels = pngChunk('IDAT', deflateSync(Buffer.alloc(5)));
const end = pngChunk('IEND', Buffer.alloc(0));

it.each([
  ['PNG', pictures.png, 'image/png'],
  ['JPEG', pictures.jpeg, 'image/jpeg'],
  ['WebP', pictures.webp, 'image/webp'],
  ['WebP with transparency', pictures.webpWithAlpha, 'image/webp'],
  ['lossless WebP', pictures.webpLossless, 'image/webp'],
])('OBJ-07 AK5: with a %s of a browser should accept it', async (_name, picture, type) => {
  const result = await cleaner.clean(picture);

  expect(result).toMatchObject({ ok: true, image: { type, width: 24, height: 16 } });
});

it('with a PNG should keep every pixel', async () => {
  const bytes = await cleaned(pictures.png);

  expect(await pixelsOf(bytes)).toEqual(await pixelsOf(pictures.png));
});

it('with a transparent WebP should keep it transparent', async () => {
  const bytes = await cleaned(pictures.webpWithAlpha);

  expect((await sharp(bytes).stats()).isOpaque).toBe(false);
});

it('with a picture a camera took sideways should turn it upright', async () => {
  const picture = await sharp(pictures.jpeg).withMetadata({ orientation: 6 }).toBuffer();

  const result = await cleaner.clean(picture);

  expect(result).toMatchObject({ ok: true, image: { width: 16, height: 24 } });
});

it.each([
  ['PNG text', withPngChunks(pngChunk('tEXt', secret))],
  ['PNG camera data', withPngChunks(pngChunk('eXIf', secret))],
  ['data after the end of a PNG', Buffer.concat([pictures.png, secret])],
  ['JPEG camera data', withJpegSegments(jpegSegment(0xe1, secret))],
  ['a JPEG comment', withJpegSegments(jpegSegment(0xfe, secret))],
  ['data after the end of a JPEG', Buffer.concat([pictures.jpeg, secret])],
  ['WebP camera data', withWebpChunk(pictures.webp, 'EXIF', secret)],
  ['WebP document data', withWebpChunk(pictures.webpWithAlpha, 'XMP ', secret)],
  ['an unknown part of a WebP', withWebpChunk(pictures.webpLossless, 'NOTE', secret)],
  ['data after the end of a WebP', Buffer.concat([pictures.webp, secret])],
])('OBJ-07 AK4: with %s should not let it into the store', async (_name, picture) => {
  const result = await cleaner.clean(picture);

  const stored = result.ok ? Buffer.from(result.image.bytes) : Buffer.alloc(0);
  expect(picture.includes(secret)).toBe(true);
  expect(stored.includes(secret)).toBe(false);
});

it('OBJ-07 AK4: with real camera data should remove it and the colour profile', async () => {
  const picture = await sharp(pictures.jpeg)
    .keepIccProfile()
    .withExif({ IFD0: { Artist: 'Mira' }, IFD3: { GPSLatitude: '51/1 20/1 23/1' } })
    .toBuffer();

  const bytes = await cleaned(picture);

  const [before, after] = [await sharp(picture).metadata(), await sharp(bytes).metadata()];
  expect([before.exif, before.icc]).toEqual([expect.any(Buffer), expect.any(Buffer)]);
  expect([after.exif, after.icc, after.xmp]).toEqual([undefined, undefined, undefined]);
});

it.each([
  ['nothing', Buffer.alloc(0)],
  ['a text', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
  ['a GIF', Buffer.from('GIF89a')],
  ['a page that calls itself a picture', Buffer.from('<!doctype html><img>')],
])('B9: with %s should refuse the type', async (_name, picture) => {
  expect(await cleaner.clean(picture)).toEqual({ ok: false, code: 'unsupported_media_type' });
});

it.each([
  ['a PNG that is cut off', pictures.png.subarray(0, 300)],
  ['a PNG without pixels', png(pngHeader(1, 1), end)],
  ['a PNG without a header', png(pixels, end)],
  ['a PNG with an impossible kind of colour', png(pngHeader(1, 1, 8, 5, 0, 0, 0), pixels, end)],
  ['a PNG that lacks its palette', png(pngHeader(1, 1, 8, 3, 0, 0, 0), pixels, end)],
  ['a PNG that is too wide', png(pngHeader(4_097, 1), pixels, end)],
  ['a PNG of enormous size', png(pngHeader(0xffffffff, 0xffffffff), pixels, end)],
  ['a PNG without height', png(pngHeader(1, 0), pixels, end)],
  ['a JPEG that is cut off', pictures.jpeg.subarray(0, 700)],
  ['a JPEG without a scan', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
  ['a WebP that is cut off', pictures.webp.subarray(0, 100)],
])('B9: with %s should refuse it', async (_name, picture) => {
  expect(await cleaner.clean(picture)).toEqual({ ok: false, code: 'invalid_image' });
});

it('B9: with a small file that unpacks to an enormous picture should refuse it', async () => {
  const picture = await sharp({
    create: { width: 10_000, height: 10_000, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer();

  expect(await cleaner.clean(picture)).toEqual({ ok: false, code: 'invalid_image' });
});

it.each(Object.entries(pictures))(
  'B9: with a damaged %s should either store a sound picture or refuse it',
  async (_name, picture) => {
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) & 0x7f_ff_ff_ff;
      return seed % below;
    };
    const damaged = Array.from({ length: 6 }, () => {
      const copy = Buffer.from(picture);
      copy[12 + random(copy.length - 12)] = random(256);
      return copy;
    });

    const results = await Promise.all(damaged.map((copy) => cleaner.clean(copy)));

    const images = results.flatMap((result) => (result.ok ? [result.image] : []));
    const sizes = await Promise.all(images.map(({ bytes }) => sharp(bytes).metadata()));
    expect(sizes).toMatchObject(images.map(({ width, height }) => ({ width, height })));
  },
);

it('OBJ-07 AK5: with a moving WebP should keep its first picture', async () => {
  const frames = await Promise.all(['red', 'blue'].map(plainPicture));
  const moving = await sharp(frames, { join: { animated: true } })
    .webp({ lossless: true })
    .toBuffer();

  const bytes = await cleaned(moving);

  const [red = 0, , blue = 0] = await pixelsOf(bytes);
  expect((await sharp(moving).metadata()).pages).toBe(2);
  expect((await sharp(bytes).metadata()).pages).toBeUndefined();
  expect(red).toBeGreaterThan(200);
  expect(blue).toBeLessThan(50);
});

it('B9: with a picture that takes too long should give up and take the next one', async () => {
  const impatient = new ProcessCleaner(1);

  const results = await Promise.allSettled([1, 2, 3, 4].map(() => impatient.clean(pictures.png)));

  expect(results).toMatchObject(Array(4).fill({ reason: { code: 'unavailable' } }));
});
