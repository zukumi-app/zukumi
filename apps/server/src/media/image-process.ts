import { buffer } from 'node:stream/consumers';
import sharp from 'sharp';
import { encodePicture } from './encode-picture.ts';

/**
 * A process of its own for one picture. It gets the longest edge as its argument, the side if the
 * picture has to become a square, and the picture as its input. The answer is a line of JSON, followed
 * by the bytes of the new picture.
 */
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: ['VipsForeignLoadPngBuffer', 'VipsForeignLoadJpegBuffer', 'VipsForeignLoadWebpBuffer'],
});
sharp.concurrency(1);

const [longestEdge = 0, squareSide] = process.argv.slice(2).map(Number);
const input = await buffer(process.stdin);
const encoded = await encodePicture(input, longestEdge, squareSide).catch(() => null);
if (encoded === null) {
  process.stdout.write(`${JSON.stringify({ ok: false })}\n`);
} else {
  const { bytes, ...about } = encoded;
  process.stdout.write(`${JSON.stringify({ ok: true, ...about })}\n`);
  process.stdout.write(bytes);
}
