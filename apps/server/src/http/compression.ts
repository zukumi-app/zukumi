import type { FastifyReply } from 'fastify';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

type Encoding = 'br' | 'gzip';

const compressors: Readonly<Record<Encoding, (text: string) => Promise<Buffer>>> = {
  br: (text) =>
    promisify(brotliCompress)(text, {
      params: {
        [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
        [constants.BROTLI_PARAM_QUALITY]: 4,
      },
    }),
  gzip: (text) => promisify(gzip)(text, { level: 4 }),
};

/** Best encoding both sides know, or `null` if the client accepts none. */
export function chooseEncoding(accepted: string | undefined): Encoding | null {
  const names = (accepted ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => !/;\s*q=0(\.0*)?$/.test(entry))
    .map((entry) => entry.split(';', 1)[0]);
  return (['br', 'gzip'] as const).find((name) => names.includes(name)) ?? null;
}

export function compress(text: string, encoding: Encoding): Promise<Buffer> {
  return compressors[encoding](text);
}

/** Answers with JSON that is already written out, as small as the client can take it. */
export async function sendJson(
  reply: FastifyReply,
  text: string,
  accepted: string | undefined,
): Promise<void> {
  const encoding = chooseEncoding(accepted);
  reply.header('vary', 'accept-encoding').type('application/json; charset=utf-8');
  if (encoding === null) {
    await reply.send(text);
    return;
  }
  await reply.header('content-encoding', encoding).send(await compress(text, encoding));
}
