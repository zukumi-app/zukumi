import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { checkFile, decryptFile, encryptFile } from './encryption.ts';

const { publicKey, privateKey } = generateKeyPairSync('x25519');
const text = 'Quittengelee im Keller. '.repeat(20_000);
let directory: string;
const path = (name: string) => join(directory, name);

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-encryption-'));
  await writeFile(path('plain'), text);
  return () => rm(directory, { recursive: true });
});

it('with the private key should give back every byte', async () => {
  const written = await encryptFile(path('plain'), path('safe'), publicKey, 'database');

  await decryptFile(path('safe'), path('back'), privateKey, 'database');

  expect(await readFile(path('back'), 'utf8')).toBe(text);
  expect(written.bytes).toBe((await readFile(path('safe'))).length);
  expect((await readFile(path('safe'))).includes('Quittengelee')).toBe(false);
});

it('with an empty file should give back an empty one', async () => {
  await writeFile(path('plain'), '');
  await encryptFile(path('plain'), path('safe'), publicKey, 'database');

  await decryptFile(path('safe'), path('back'), privateKey, 'database');

  expect(await readFile(path('back'), 'utf8')).toBe('');
});

it('with the same file twice should write something else each time', async () => {
  const first = await encryptFile(path('plain'), path('one'), publicKey, 'database');

  const second = await encryptFile(path('plain'), path('two'), publicKey, 'database');

  expect(second.sha256).not.toBe(first.sha256);
});

it.each([
  ['the start', 0],
  ['the key of the file', 10],
  ['the content', 1000],
  ['the end', -1],
])('with a changed byte in %s should refuse it and leave nothing', async (_name, place) => {
  await encryptFile(path('plain'), path('safe'), publicKey, 'database');
  const bytes = await readFile(path('safe'));
  const index = place < 0 ? bytes.length + place : place;
  bytes.writeUInt8(bytes.readUInt8(index) ^ 1, index);
  await writeFile(path('safe'), bytes);

  const attempt = decryptFile(path('safe'), path('back'), privateKey, 'database');

  await expect(attempt).rejects.toMatchObject({ name: 'UnreadableBackup' });
  expect((await readdir(directory)).toSorted()).toEqual(['plain', 'safe']);
});

it.each([20, 60, 5000])('with only %d bytes left should refuse it', async (length) => {
  await encryptFile(path('plain'), path('safe'), publicKey, 'database');
  await writeFile(path('safe'), (await readFile(path('safe'))).subarray(0, length));

  const attempt = checkFile(path('safe'), privateKey, 'database');

  await expect(attempt).rejects.toMatchObject({ name: 'UnreadableBackup' });
});

it('with a file passed off as another one should refuse it', async () => {
  await encryptFile(path('plain'), path('safe'), publicKey, 'pictures/a');

  const attempt = checkFile(path('safe'), privateKey, 'pictures/b');

  await expect(attempt).rejects.toMatchObject({ name: 'UnreadableBackup' });
});

it('with the key of somebody else should refuse it', async () => {
  await encryptFile(path('plain'), path('safe'), publicKey, 'database');
  const other = generateKeyPairSync('x25519');

  const attempt = checkFile(path('safe'), other.privateKey, 'database');

  await expect(attempt).rejects.toMatchObject({ name: 'UnreadableBackup' });
});

it('with a source that is missing should say so and leave nothing', async () => {
  const attempt = encryptFile(path('nothing'), path('safe'), publicKey, 'database');

  await expect(attempt).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readdir(directory)).toEqual(['plain']);
});
