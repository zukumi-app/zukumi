import sharp, { type Sharp } from 'sharp';
import type { ImageType } from './image-cleaner.ts';

export interface EncodedPicture {
  readonly type: ImageType;
  readonly width: number;
  readonly height: number;
  readonly bytes: Buffer;
}

type Encoder = readonly [type: ImageType, encode: (picture: Sharp) => Sharp];

const webp: Encoder = ['image/webp', (picture) => picture.webp({ quality: 90, effort: 2 })];
const encoders: Readonly<Record<string, Encoder>> = {
  png: ['image/png', (picture) => picture.png()],
  jpeg: ['image/jpeg', (picture) => picture.jpeg({ quality: 90 })],
  webp,
};

/**
 * Fails with anything damaged or larger than what browsers send. Metadata are left behind. With a side,
 * the middle of the picture becomes a square of this size.
 */
export async function encodePicture(
  picture: Buffer,
  longestEdge: number,
  squareSide?: number,
): Promise<EncodedPicture> {
  const decoded = sharp(picture, { autoOrient: true, limitInputPixels: longestEdge ** 2 });
  const { format, width, height } = await decoded.metadata();
  const encoder = encoders[format];
  if (encoder === undefined || Math.max(width, height) > longestEdge) {
    throw new Error('The picture is not allowed');
  }
  const [type, encodeAs] = squareSide === undefined ? encoder : webp;
  const shown =
    squareSide === undefined
      ? decoded
      : decoded.resize(squareSide, squareSide, { fit: 'cover', position: 'centre' });
  const { data, info } = await encodeAs(shown).toBuffer({ resolveWithObject: true });
  return { type, width: info.width, height: info.height, bytes: data };
}
