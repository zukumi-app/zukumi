import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { keepWebFiles } from './keep-web-files.ts';

const dayMs = 24 * 60 * 60 * 1000;
const start = new Date('2026-12-01T00:00:00Z');
let place: string;
let kept: string;

beforeEach(async () => {
  place = await mkdtemp(join(tmpdir(), 'zukumi-web-files-'));
  kept = join(place, 'kept');
  await mkdir(kept);
});

afterEach(async () => {
  await rm(place, { recursive: true });
});

function after(days: number): Date {
  return new Date(start.getTime() + days * dayMs);
}

/** A version of the web app whose files contain their own name. */
async function version(...names: string[]): Promise<string> {
  const root = await mkdtemp(join(place, 'version-'));
  await mkdir(join(root, '_nuxt/builds'), { recursive: true });
  await writeFile(join(root, '200.html'), 'shell');
  await writeFile(join(root, '_nuxt/builds/latest.json'), '{}');
  for (const name of names) await writeFile(join(root, '_nuxt', name), name);
  return root;
}

async function keptFiles(): Promise<string[]> {
  const entries = await readdir(join(kept, '_nuxt'), { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map(({ name }) => name)
    .toSorted();
}

it('ZUS-06 AK1: with a new version should keep the files of the old one', async () => {
  await keepWebFiles(await version('a.1.js', 'a.1.js.br', 'same.js'), kept, start);

  const result = await keepWebFiles(await version('a.2.js', 'same.js'), kept, after(1));

  expect(result).toEqual({ added: 1, removed: 0 });
  expect(await keptFiles()).toEqual(['a.1.js', 'a.1.js.br', 'a.2.js', 'same.js']);
  expect(await readFile(join(kept, '_nuxt/a.1.js'), 'utf8')).toBe('a.1.js');
});

it('ZUS-06 AK1: with an old version that was current for a year should still keep it for 30 days', async () => {
  await keepWebFiles(await version('a.1.js'), kept, start);
  await keepWebFiles(await version('a.2.js'), kept, after(365));

  await keepWebFiles(await version('a.2.js'), kept, after(395));

  expect(await keptFiles()).toEqual(['a.1.js', 'a.2.js']);
});

it('ZUS-06 AK1: with files replaced more than 30 days ago should remove them', async () => {
  await keepWebFiles(await version('a.1.js'), kept, start);
  await keepWebFiles(await version('a.2.js'), kept, after(1));

  const result = await keepWebFiles(await version('a.3.js'), kept, after(31.1));

  expect(result).toEqual({ added: 1, removed: 1 });
  expect(await keptFiles()).toEqual(['a.2.js', 'a.3.js']);
});

it('ZUS-06 AK1: with the old version started again should keep its files for as long as it runs', async () => {
  const [first, second] = [await version('a.1.js'), await version('a.2.js')];
  await keepWebFiles(first, kept, start);
  await keepWebFiles(second, kept, after(1));
  await keepWebFiles(first, kept, after(2));

  await keepWebFiles(first, kept, after(100));

  expect(await keptFiles()).toEqual(['a.1.js']);
});

it('with files outside of the hashed ones should not keep them', async () => {
  await keepWebFiles(await version('a.1.js'), kept, start);

  expect((await readdir(kept)).toSorted()).toEqual(['_nuxt', 'current.json']);
  expect(await keptFiles()).not.toContain('latest.json');
});

it.each(['', '["a.1', '{}'])(
  'with the list damaged to "%s" by an interrupted update should start and remove nothing yet',
  async (damaged) => {
    await keepWebFiles(await version('a.1.js'), kept, start);
    await keepWebFiles(await version('a.2.js'), kept, start);
    await writeFile(join(kept, 'current.json'), damaged);

    const result = await keepWebFiles(await version('a.3.js'), kept, after(31));

    expect(result).toEqual({ added: 1, removed: 0 });
    expect(await keptFiles()).toEqual(['a.1.js', 'a.2.js', 'a.3.js']);
    expect(await keepWebFiles(await version('a.3.js'), kept, after(62))).toMatchObject({
      removed: 2,
    });
  },
);
