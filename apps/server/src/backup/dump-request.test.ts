import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { requestDump } from './dump-request.ts';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'zukumi-exchange-'));
  return () => rm(directory, { recursive: true });
});

/** Waits like the other container and answers. */
async function answer(...files: readonly string[]): Promise<void> {
  await vi.waitFor(async () => {
    expect(await readdir(directory)).toEqual(['dump.request']);
  });
  for (const name of files) await writeFile(join(directory, name), 'tables');
}

it('with an answer should return the place of the dump', async () => {
  const [path] = await Promise.all([requestDump(directory), answer('database', 'dump.done')]);

  expect(path).toBe(join(directory, 'database'));
});

it('with a failure should say so', async () => {
  const results = await Promise.allSettled([requestDump(directory), answer('dump.failed')]);

  expect(results[0]).toMatchObject({ reason: { message: 'The database could not be read' } });
});

it('with an answer to an earlier request should wait for its own', async () => {
  await writeFile(join(directory, 'dump.done'), '');
  await writeFile(join(directory, 'database'), 'old');

  const attempt = requestDump(directory, { timeLimitMs: 10 });

  await expect(attempt).rejects.toThrow('in time');
  expect(await readdir(directory)).toEqual([]);
});
