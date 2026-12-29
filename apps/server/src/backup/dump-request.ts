import { access, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { isMissing } from './backup-set.ts';

export const exchangedFiles = {
  request: 'dump.request',
  done: 'dump.done',
  failed: 'dump.failed',
  database: 'database',
} as const;

const pauseMs = 1000;

/**
 * Asks the container with the tools of the database for a dump, through a directory both share. Returns
 * its path. Whoever asks has to delete the file, because it is not encrypted.
 */
export async function requestDump(
  directory: string,
  { timeLimitMs = 60 * 60_000 }: { readonly timeLimitMs?: number } = {},
): Promise<string> {
  const path = (name: keyof typeof exchangedFiles) => join(directory, exchangedFiles[name]);
  // An answer to an earlier request must not count.
  for (const name of ['done', 'failed', 'database'] as const) await rm(path(name), { force: true });
  await writeFile(path('request'), '');
  const endsAt = performance.now() + timeLimitMs;
  while (performance.now() < endsAt) {
    if (await exists(path('failed'))) throw new Error('The database could not be read');
    if (await exists(path('done'))) return path('database');
    await pause(pauseMs);
  }
  await rm(path('request'), { force: true });
  throw new Error('Nobody has read the database in time');
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}
