import { limits } from '@zukumi/model';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { pictures } from '../../test/support/pictures.ts';
import { encodePicture } from './encode-picture.ts';

it.each([
  ['JPEG', pictures.jpeg],
  ['PNG', pictures.png],
  ['WebP', pictures.webp],
])('OBJ-07 AK4: with place and camera in a %s should leave them behind', async (_name, picture) => {
  const photo = await sharp(picture)
    .withExif({ IFD0: { Artist: 'Mira' }, IFD3: { GPSLatitude: '51/1 20/1 23/1' } })
    .toBuffer();

  const { bytes } = await encodePicture(photo, limits.imageEdge);

  const [before, after] = [await sharp(photo).metadata(), await sharp(bytes).metadata()];
  expect(before.exif).toEqual(expect.any(Buffer));
  expect([after.exif, after.icc, after.xmp]).toEqual([undefined, undefined, undefined]);
});
