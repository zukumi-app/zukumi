import { limits } from '@zukumi/model';
import { z } from 'zod';
import { type CleaningResult, imageTypes } from './image-cleaner.ts';

/** No encoded picture is larger than its pixels, apart from a few bytes. */
export const largestAnswer = limits.imageEdge ** 2 * 4 + 1024 * 1024;

const edgeSchema = z.number().int().min(1).max(limits.imageEdge);
const answerSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    type: z.enum(imageTypes),
    width: edgeSchema,
    height: edgeSchema,
  }),
  z.object({ ok: z.literal(false) }),
]);

/** A line of JSON, followed by the bytes of the new picture. Whoever sends it is not trusted. */
export function readAnswer(answer: Buffer): CleaningResult {
  const end = answer.indexOf('\n');
  const result = answerSchema.parse(JSON.parse(answer.toString('utf8', 0, end)));
  if (!result.ok) return { ok: false, code: 'invalid_image' };
  const { type, width, height } = result;
  const bytes = answer.subarray(end + 1);
  if (typeOf(bytes) !== type) throw new Error('The answer is not the picture it claims to be');
  return { ok: true, image: { type, width, height, bytes } };
}

export function writeAnswer(result: CleaningResult): Buffer {
  if (!result.ok) return Buffer.from(`${JSON.stringify({ ok: false })}\n`);
  const { bytes, ...about } = result.image;
  return Buffer.concat([Buffer.from(`${JSON.stringify({ ok: true, ...about })}\n`), bytes]);
}

/** What the first bytes say. What a browser claims about the type does not count. */
export function typeOf(bytes: Uint8Array): (typeof imageTypes)[number] | null {
  const start = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return start.startsWith('RIFF') && start.endsWith('WEBP') ? 'image/webp' : null;
}
