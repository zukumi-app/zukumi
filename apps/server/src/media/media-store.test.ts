import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DirectoryStore } from './media-store.ts';

const key = '0b0e7a52-6d7c-4a53-9d43-0b6f7f0e2a11/abc123';
let directory: string;
let store: DirectoryStore;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-media-'));
  store = new DirectoryStore(directory);
});

afterEach(async () => {
  await rm(directory, { recursive: true });
});

async function read(from = key): Promise<string | null> {
  const picture = await store.get(from);
  return picture === null ? null : (await buffer(picture)).toString();
}

it('with a stored picture should give it back and leave no unfinished file', async () => {
  await store.put(key, Buffer.from('picture'));

  expect(await read()).toBe('picture');
  expect(await readdir(directory)).toEqual([key.split('/')[0]]);
});

it.each([
  [key, true],
  ['0b0e7a52-6d7c-4a53-9d43-0b6f7f0e2a11/def456', false],
])('with a single picture should tell whether %s is there: %s', async (asked, isThere) => {
  await store.put(key, Buffer.from('picture'));

  expect(await store.has(asked)).toBe(isThere);
});

it('with the same picture stored by two instances at once should keep it whole', async () => {
  const other = new DirectoryStore(directory);

  await Promise.all([store, other, store].map((each) => each.put(key, Buffer.from('picture'))));

  expect(await read()).toBe('picture');
});

it('with a picture that does not exist should say so', async () => {
  expect(await read()).toBeNull();
});

it('with a deleted picture should no longer find it, also when deleted twice', async () => {
  await store.put(key, Buffer.from('picture'));
  await store.delete(key);

  await store.delete(key);

  expect(await read()).toBeNull();
});

it.each(['../secret', 'a/../../secret', '/etc/passwd', 'a', 'a/b/c', 'A/b'])(
  'with the key %s should not leave its directory',
  async (path) => {
    await expect(store.put(path, Buffer.from('x'))).rejects.toThrow('Invalid key');
  },
);

it('with a missing directory should fail the check at the start', async () => {
  const missing = new DirectoryStore(join(directory, 'missing'));

  await expect(missing.check()).rejects.toThrow('ENOENT');
});
