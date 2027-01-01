import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import { BoardFiles } from './board-files.ts';

const name = 'ab'.repeat(32);
const now = new Date('2026-12-25T12:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
let directory: string;
let board: Id;
let files: BoardFiles;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-files-'));
  board = randomUUID();
  await mkdir(join(directory, board));
  files = new BoardFiles(directory);
  return () => rm(directory, { recursive: true });
});

async function store(file: string, content: string, storedAt: Date): Promise<void> {
  const path = join(directory, board, file);
  await writeFile(path, content);
  await utimes(path, storedAt, storedAt);
}

const contentOf = (file: string) => readFile(join(directory, board, file), 'utf8');
const left = () => readdir(join(directory, board));

it('with a file put aside and its place free should bring it back', async () => {
  await store(`${name}.gone`, 'picture', minutesAgo(90));

  const names = await files.namesOn(board);

  expect(names).toEqual([name]);
  expect(await left()).toEqual([name]);
  expect(await contentOf(name)).toBe('picture');
});

it('with a file put aside and stored again since should keep the new one with its age', async () => {
  await store(`${name}.gone`, 'old', minutesAgo(90));
  await store(name, 'new', minutesAgo(1));

  const names = await files.namesOn(board);
  const isGone = await files.discard(board, name, now);

  expect(names).toEqual([name]);
  expect(isGone).toBe(false);
  expect(await left()).toEqual([name]);
  expect(await contentOf(name)).toBe('new');
  expect((await stat(join(directory, board, name))).mtime).toEqual(minutesAgo(1));
});

it.each([
  [61, true],
  [59, false],
])('with a file stored %d minutes ago should delete it: %s', async (minutes, isDeleted) => {
  await store(name, 'picture', minutesAgo(minutes));

  const isGone = await files.discard(board, name, now);

  expect(isGone).toBe(isDeleted);
  expect(await left()).toEqual(isDeleted ? [] : [name]);
});

it('with files of another kind should not name them', async () => {
  await store('notes.txt', 'x', minutesAgo(90));

  expect(await files.namesOn(board)).toEqual([]);
});

it('with a board without files should name none', async () => {
  expect(await files.namesOn(randomUUID())).toEqual([]);
});

it.each(['../outside', '', name.slice(1)])(
  'with the name "%s" should refuse to delete',
  async (wrong) => {
    await expect(files.discard(board, wrong, now)).rejects.toThrow('Invalid name');
  },
);

it('with other directories should name only boards', async () => {
  await mkdir(join(directory, 'lost+found'));

  expect(await files.boards()).toEqual([board]);
});

it('with files an interruption has left half written should delete those older than a day', async () => {
  const [old, fresh] = [minutesAgo(24 * 60 + 1), minutesAgo(24 * 60 - 1)];
  const [oldUpload, freshUpload] = [`${randomUUID()}.part`, `${randomUUID()}.part`];
  const other = 'cd'.repeat(32);
  await store(`${name}.part`, 'half', old);
  await store(`${other}.part`, 'half', fresh);
  await store(name, 'picture', old);
  await store('notes.part', 'x', old);
  await store(join('..', oldUpload), 'half', old);
  await store(join('..', freshUpload), 'half', fresh);

  const erased = await files.eraseUnfinished(now);

  expect(erased).toBe(2);
  expect((await left()).toSorted()).toEqual([name, `${other}.part`, 'notes.part'].toSorted());
  expect((await readdir(directory)).toSorted()).toEqual([board, freshUpload].toSorted());
});
