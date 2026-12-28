import { request } from 'node:http';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import type { Client } from '../test/support/client.ts';
import { signIn } from '../test/support/server.ts';
import { createFilledBoard } from './prepare.ts';
import { report, times } from './report.ts';

const rounds = 20;
const referenceBytesPerSecond = 20_000_000 / 8;
let database: Database;
let mira: Client;

beforeAll(async () => {
  database = connect(inject('measuredDatabase'));
  mira = await signIn(inject('instances')[0] ?? '', 'mira');
});

afterAll(async () => {
  await database.destroy();
});

interface Transfer {
  readonly bytes: number;
  readonly milliseconds: number;
}

function load(path: string, encoding: string): Promise<Transfer> {
  const startedAt = performance.now();
  return new Promise((resolve, reject) => {
    request(
      new URL(path, mira.url),
      { headers: { cookie: mira.cookie, 'accept-encoding': encoding } },
      (response) => {
        let bytes = 0;
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.length;
        });
        response.on('end', () => {
          resolve({ bytes, milliseconds: performance.now() - startedAt });
        });
      },
    )
      .on('error', reject)
      .end();
  });
}

async function repeat(path: string, encoding: string): Promise<Transfer[]> {
  const transfers: Transfer[] = [];
  for (let round = 0; round < rounds; round += 1) transfers.push(await load(path, encoding));
  return transfers;
}

it.each([
  ['Q-06', 500],
  ['Q-07', 10_000],
])('%s: size and time of the document with %i notes', async (_requirement, notes) => {
  const board = await createFilledBoard(database, notes);
  const path = `/api/boards/${board}/document`;

  const first = await load(path, 'br');
  const plain = await load(path, 'identity');
  const brotli = await repeat(path, 'br');
  const gzip = await repeat(path, 'gzip');
  const preview = await load(`/api/boards/${board}/preview`, 'identity');

  const compressed = brotli[0]?.bytes ?? 0;
  report(`Document with ${String(notes)} notes`, {
    'uncompressed kB': plain.bytes / 1000,
    'Brotli kB': compressed / 1000,
    'gzip kB': (gzip[0]?.bytes ?? 0) / 1000,
    'first request, loaded from the database, ms': first.milliseconds,
    ...times(
      'Brotli',
      brotli.map(({ milliseconds }) => milliseconds),
    ),
    ...times(
      'gzip',
      gzip.map(({ milliseconds }) => milliseconds),
    ),
    'transfer at 20 Mbit/s, calculated, ms': (compressed / referenceBytesPerSecond) * 1000,
    'preview kB': preview.bytes / 1000,
    'preview ms': preview.milliseconds,
  });
  expect(compressed).toBeLessThan(plain.bytes);
});
