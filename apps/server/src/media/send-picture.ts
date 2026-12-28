import type { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type { ImageType } from './image-cleaner.ts';

/** Sends a picture unless the browser has it already. */
export async function sendPicture(
  reply: FastifyReply,
  knownTag: string | undefined,
  { type, checksum }: { readonly type: ImageType; readonly checksum: Buffer },
  read: () => Promise<Readable>,
): Promise<void> {
  const tag = `"${checksum.toString('hex')}"`;
  reply.headers({
    etag: tag,
    // Opened on its own, a picture must not be able to do anything.
    'content-security-policy': "default-src 'none'; sandbox",
    'cross-origin-resource-policy': 'same-origin',
  });
  if (knownTag === tag) await reply.status(304).send();
  else await reply.type(type).send(await read());
}
