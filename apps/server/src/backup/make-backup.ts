import type { KeyObject } from 'node:crypto';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  databaseFile,
  isMissing,
  manifestPath,
  nameOf,
  namesIn,
  placesIn,
  settingsKeyFile,
  type Manifest,
} from './backup-set.ts';
import { exists } from './dump-request.ts';
import { encryptFile } from './encryption.ts';
import { picturesIn } from './picture-files.ts';

export interface BackupSource {
  /** Writes the whole database to a file and returns its path. */
  readonly dumpDatabase: () => Promise<string>;
  readonly mediaDirectory: string;
  /** Without this file, nobody could read some of the settings in the database. */
  readonly settingsKeyPath: string;
}

/**
 * First the database, then the pictures. So every picture the database names is there. Pictures never
 * change, so each is stored once for all backups. Returns the name of the new set.
 */
export async function makeBackup(
  { dumpDatabase, mediaDirectory, settingsKeyPath }: BackupSource,
  directory: string,
  recipient: KeyObject,
  startedAt: Date,
): Promise<string> {
  const name = nameOf(startedAt);
  const places = placesIn(directory);
  const finished = join(places.sets, name);
  const unfinished = `${finished}.part`;
  await removeUnfinished(places.sets);
  await mkdir(unfinished, { recursive: true, mode: 0o700 });
  const encrypt = (source: string, file: string) =>
    encryptFile(source, join(unfinished, file), recipient, file);
  try {
    const database = await consume(await dumpDatabase(), (dump) => encrypt(dump, databaseFile));
    const settingsKey = await encrypt(settingsKeyPath, settingsKeyFile);
    const pictures = await storePictures(mediaDirectory, places.pictures, recipient);
    const manifest: Manifest = {
      format: 1,
      startedAt: startedAt.toISOString(),
      database,
      settingsKey,
      pictures,
    };
    await writeDurably(manifestPath(unfinished), JSON.stringify(manifest));
    await rename(unfinished, finished);
  } catch (error) {
    await rm(unfinished, { recursive: true, force: true });
    throw error;
  }
  return name;
}

/** Deletes the file in any case, because it is not encrypted. */
async function consume<T>(path: string, work: (path: string) => Promise<T>): Promise<T> {
  try {
    return await work(path);
  } finally {
    await rm(path, { force: true });
  }
}

/** What an interruption has left behind. */
async function removeUnfinished(directory: string): Promise<void> {
  for (const name of await namesIn(directory)) {
    if (name.endsWith('.part')) await rm(join(directory, name), { recursive: true });
  }
}

/** Returns all pictures that are safe now. */
async function storePictures(
  mediaDirectory: string,
  target: string,
  recipient: KeyObject,
): Promise<string[]> {
  const stored: string[] = [];
  for (const picture of await picturesIn(mediaDirectory)) {
    const path = join(target, picture);
    const isStored =
      (await exists(path)) ||
      (await storePicture(join(mediaDirectory, picture), path, recipient, picture));
    if (isStored) stored.push(picture);
  }
  return stored;
}

/** Tells whether it was still there. It may be deleted for good since the directory was read. */
async function storePicture(
  source: string,
  target: string,
  recipient: KeyObject,
  name: string,
): Promise<boolean> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  try {
    await encryptFile(source, target, recipient, name);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

async function writeDurably(path: string, text: string): Promise<void> {
  const file = await open(path, 'w', 0o600);
  try {
    await file.writeFile(text);
    await file.sync();
  } finally {
    await file.close();
  }
}
