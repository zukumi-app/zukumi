import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { chooseEncoding, compress } from './compression.ts';

it.each([
  ['gzip, deflate, br, zstd', 'br'],
  ['gzip;q=0.8, deflate', 'gzip'],
  ['GZIP', 'gzip'],
  ['br;q=0, gzip', 'gzip'],
  ['br;q=0.0', null],
  ['identity', null],
  ['', null],
  [undefined, null],
])('with the header %s should choose %s', (header, encoding) => {
  expect(chooseEncoding(header)).toBe(encoding);
});

it('with Brotli should keep the text', async () => {
  const compressed = await compress('Grüße', 'br');

  expect(brotliDecompressSync(compressed).toString()).toBe('Grüße');
});

it('with gzip should keep the text', async () => {
  const compressed = await compress('Grüße', 'gzip');

  expect(gunzipSync(compressed).toString()).toBe('Grüße');
});
