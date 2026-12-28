import { randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import type { Id } from '@zukumi/model';
import type { Client } from './client.ts';

/** Small pictures of 24 by 16 pixels, encoded by the canvas of a browser. */
export const pictures = {
  png: decode([
    'iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAYAAAAMJL+VAAAB+UlEQVR4AdyTT0tVURTFz9nLPkeTBg2aNChC+iNJvEgp',
    'qQgKhIIoCgqqifAGFSWhJBUPMiQp0XpofywpREERB34o79nnuva57zm4F3mCOPHCYu+z77tn/9Y+54nb5+cANpg72fN6',
    '5lTvyFR3bWzy9KUP42f6PzbOXZkY67n2ZbT3xvTwhVvNl7XBn/WLt/8M9d39/7T//tLjyw9XHww8Wr939clGeeKVEW3m',
    'DsE5ZIwZY/Cea0HwrHtGJ8goZZ45j5AkEliz3JWeSoNcAOcPSZQumFSAJN8F9WBNClluApBTEQJlLO3vKg2CF2TeaE0e',
    'amSs5RDRthuriUcQbsq8cAK6EbjSU2mQt8gjyYscMFdGbzJSk1pTgSgEEUBkM1Npf1dpsE2fyBxs3kmkNwdtWnXgO7pI',
    'Z2BRducgCkgDaCICckCiUXLeAXYu4HuBkRfOeDatbyLQeUSBpOlGWPSSqGytzJW0FoOIBDoMXEfWo+WMgeo4IhWjB/Id',
    'bo29z+km0pWSWFM0ZyKR9c4NWjQkFTUXtqaydGuKWbfPwVwoXWT8vyh/E3bj4Nna7ztDq3OD9ZXmzRfLM9eHl74OjC5O',
    '9r37N1FrLIyf//S3cfbz/PvuqV9vT3z7MXJ8dvbNsfnmq6ML358fWZyuH+7ooPyDva4r13SvG5a/3wIAAP//HoZt9QAA',
    'AAZJREFUAwBf3NEhddVczgAAAABJRU5ErkJggg==',
  ]),
  jpeg: decode([
    '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEA',
    'AAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRi',
    'WFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAA',
    'ADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABi',
    'mQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKn',
    'AAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMA',
    'LgAgADIAMAAxADb/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSop',
    'GR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgo',
    'KCgoKCgoKCgoKCj/wAARCAAQABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAABwD/xAAlEAAAAwcEAwEAAAAA',
    'AAAAAAACERIAAQMFBhQVBAcTUlST0xf/xAAWAQEBAQAAAAAAAAAAAAAAAAAEAAL/xAAbEQACAgMBAAAAAAAAAAAAAAAB',
    'AgARAxIh4f/aAAwDAQACEQMRAD8AZN3q3mVG4nFwNHFu+ZdwAQiQgiSJ3Z7Hf7dUngyf1RPoyJu9REyrLE4yPo4Vpyru',
    'BiCa0ESQv6vY7dsjUnmyf2xPm0gtumPV8AwAEDb2Iu0VbzKsstlIGjhWnEi3AIJrWZqE/q5praKiJlRuWycfRxbviRbj',
    'EIkLM1Bd2c023oNyAJvs/9k=',
  ]),
  webp: decode([
    'UklGRlYCAABXRUJQVlA4WAoAAAAgAAAAFwAADwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEA',
    'AAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRi',
    'WFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAA',
    'ADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABi',
    'mQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKn',
    'AAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMA',
    'LgAgADIAMAAxADZWUDggaAAAAJADAJ0BKhgAEAA+bS6SRiQioaEwCACADYlAE6AD0h/Z27/K1jAA/v4yWQ/9jPgWPoBX',
    '9z//E/xC336ZOVkrXXu93cbU7j0kwIfmj8YEMif/9iZiLTUcGZM9z94J76S8tnrmpMB/AAAA',
  ]),
  webpWithAlpha: decode([
    'UklGRpwCAABXRUJQVlA4WAoAAAAwAAAAFwAADwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEA',
    'AAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRi',
    'WFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAA',
    'ADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABi',
    'mQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKn',
    'AAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMA',
    'LgAgADIAMAAxADZBTFBIVAAAAAm5LkT0P8AgAEA2bilhVPk9ZJPjf3YCREyAArdtlDHv4Bcg8Ce0KIKgiFE3T2IWEPaH',
    'K6DbM7QjbM8wl25Hvly6XvPL2FujuCgKJrnUeQs4b/4VAFZQOCBSAAAAEAMAnQEqGAAQAD5tKpFFpCKhmAQAQAbEsgBO',
    'hgsQJR1AAP7u33gpGozA+dSWrv8Ntm07au9hgnRf290ihVy9saiQeoW4TlSvOah7t2fssHAAAA==',
  ]),
  webpLossless: decode([
    'UklGRmQDAABXRUJQVlA4WAoAAAAwAAAAFwAADwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEA',
    'AAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRi',
    'WFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAA',
    'ADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABi',
    'mQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKn',
    'AAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMA',
    'LgAgADIAMAAxADZWUDhMdQEAAC8XwAMQr4Ogbds4O6fzZ1YaCBqmDcW/kkt8BiBo2zZxT+z8Sc1A2jbpbv3C47//+93T',
    '21al2TrPJnfLI9d5djdMvTByC7Ri5AaqkMVO2XSe3Y1oRcgtjyhnZ5yrwFqnEItFVBFtCcQVI4aoUqwlVJHFTnB2F09p',
    'ERFCqCFSkWoEsuqUVacwu4akqDK7dmRVxt2CTScWaxWslqJKWe3IphRtNFrHLK1WRlVt023rdoAkybZpy7Zt27Zt27Zy',
    '/p3zW38AEf1X0LYNYwDtDgsAAAAAAAAAAACIiIpLzswvrW7q7B+bXdk5CkXGJKTlFFXUtfYMTS6s75+GouNTswvLa1q6',
    'Byfm1/ZOLkOxSRl5JVWN7X0jM8vbh+c3ocT03OLK+rbe4anFzYOz68dQSlZBWU1z18D43Oru8cXdSygzv6S6qaN/dGZl',
    '5+j89vkjFCYubuyfXj28fYUKy2v/SLx//fwJlVQ1tPeNTC9tHZ7fPL1///6rXwEA',
  ]),
} as const;

function decode(lines: readonly string[]): Buffer {
  return Buffer.from(lines.join(''), 'base64');
}

/** Stores a picture for the board, as a browser does before any object shows it. */
export async function uploadPicture({ url, cookie }: Client, board: Id): Promise<Id> {
  const media = randomUUID();
  const { status } = await fetch(new URL(`/api/boards/${board}/media/${media}`, url), {
    method: 'PUT',
    headers: { cookie, origin: new URL(url).origin, 'content-type': 'image/png' },
    body: new Uint8Array(pictures.png),
  });
  if (status !== 201) throw new Error(`The server answered the picture with ${String(status)}`);
  return media;
}

/** Part of a PNG with a valid checksum. */
export function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, checksum]);
}

/** Puts parts behind the header, where cameras and programs store what they know. */
export function withPngChunks(...chunks: readonly Buffer[]): Buffer {
  const end = 8 + 12 + 13;
  return Buffer.concat([pictures.png.subarray(0, end), ...chunks, pictures.png.subarray(end)]);
}

export function jpegSegment(marker: number, data: Buffer): Buffer {
  const start = Buffer.from([0xff, marker, 0, 0]);
  start.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([start, data]);
}

export function withJpegSegments(...segments: readonly Buffer[]): Buffer {
  return Buffer.concat([pictures.jpeg.subarray(0, 2), ...segments, pictures.jpeg.subarray(2)]);
}

export function withWebpChunk(picture: Buffer, type: string, data: Buffer): Buffer {
  const start = Buffer.alloc(8, type, 'latin1');
  start.writeUInt32LE(data.length, 4);
  const whole = Buffer.concat([picture, start, data, Buffer.alloc(data.length % 2)]);
  whole.writeUInt32LE(whole.length - 8, 4);
  return whole;
}
