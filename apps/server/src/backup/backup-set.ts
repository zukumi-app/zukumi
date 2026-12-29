import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * What lies in the directory for backups:
 *
 * - `sets/<time>` with the encrypted database, the encrypted key for settings that only the server can
 *   read, and a list of the pictures that belong to both
 * - `pictures/<board>/<checksum>`, each picture encrypted and only once
 * - `changes/<day>.jsonl` with what was deleted or withdrawn, ids only
 */
export const placesIn = (directory: string) =>
  ({
    sets: join(directory, 'sets'),
    pictures: join(directory, 'pictures'),
    changes: join(directory, 'changes'),
  }) as const;

export const databaseFile = 'database';
export const settingsKeyFile = 'settings-key';
const manifestFile = 'manifest.json';

const pictureSchema = z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f]{64}$/);
const writtenSchema = z.object({ bytes: z.number().int(), sha256: z.string() });
const manifestSchema = z.object({
  format: z.literal(1),
  /** Before the database was read. Everything that happened later may be missing. */
  startedAt: z.iso.datetime(),
  database: writtenSchema,
  settingsKey: writtenSchema,
  pictures: z.array(pictureSchema),
});

export type Manifest = z.infer<typeof manifestSchema>;

export interface BackupSet {
  readonly name: string;
  readonly startedAt: Date;
}

/** Colons are not allowed in names everywhere. */
export function nameOf(startedAt: Date): string {
  return startedAt
    .toISOString()
    .replaceAll(':', '-')
    .replace(/\.\d+Z$/, 'Z');
}

/** Finished ones from old to new. */
export async function backupSets(directory: string): Promise<BackupSet[]> {
  const names = await namesIn(placesIn(directory).sets);
  return names
    .flatMap((name) => {
      const time = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z$/.exec(name);
      if (time === null) return [];
      const [, day = '', hour = '', minute = '', second = ''] = time;
      return [{ name, startedAt: new Date(`${day}T${hour}:${minute}:${second}Z`) }];
    })
    .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
}

export async function readManifest(directory: string, set: string): Promise<Manifest> {
  const path = join(placesIn(directory).sets, set, manifestFile);
  return manifestSchema.parse(JSON.parse(await readFile(path, 'utf8')));
}

export function manifestPath(setDirectory: string): string {
  return join(setDirectory, manifestFile);
}

/** Nothing if there is no such directory yet. */
export async function namesIn(directory: string): Promise<string[]> {
  try {
    return await readdir(directory);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

export function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
