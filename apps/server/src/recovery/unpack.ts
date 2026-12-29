import { createHash, type KeyObject } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { databaseFile, placesIn, readManifest, settingsKeyFile } from '../backup/backup-set.ts';
import { exists } from '../backup/dump-request.ts';
import { checkFile, decryptFile, UnreadableBackup } from '../backup/encryption.ts';

export interface Checked {
  readonly pictures: number;
  /** Pictures of the list that are missing or damaged. */
  readonly lost: readonly string[];
}

/** The database is sound, but not every picture. Whoever only looks at the exit code has to notice. */
export class IncompleteBackup extends Error {
  override readonly name = 'IncompleteBackup';
  readonly checked: Checked;

  constructor(checked: Checked) {
    super('Pictures of the backup are missing or damaged');
    this.checked = checked;
  }
}

/**
 * Reads everything that belongs to a backup and keeps nothing of it. Fails without the database or the
 * key for its settings, and also if pictures are lost.
 */
export async function checkBackup(
  directory: string,
  set: string,
  key: KeyObject,
): Promise<Checked> {
  const places = placesIn(directory);
  const { database, settingsKey, pictures } = await readManifest(directory, set);
  const files = [
    [databaseFile, database],
    [settingsKeyFile, settingsKey],
  ] as const;
  for (const [name, { sha256 }] of files) {
    const path = join(places.sets, set, name);
    if ((await checksumOf(path)) !== sha256) {
      throw new UnreadableBackup(`Not the one from the list: ${name}`);
    }
    await checkFile(path, key, name);
  }
  const lost = await failing(pictures, (picture) =>
    checkFile(join(places.pictures, picture), key, picture),
  );
  const checked = { pictures: pictures.length, lost };
  if (lost.length > 0) throw new IncompleteBackup(checked);
  return checked;
}

/**
 * Writes the database and the key for its settings to the given directory. Whoever asks has to delete
 * both afterwards.
 */
export async function unpackDatabase(
  directory: string,
  set: string,
  key: KeyObject,
  target: string,
): Promise<void> {
  for (const name of [databaseFile, settingsKeyFile]) {
    await rm(join(target, name), { force: true });
    await decryptFile(join(placesIn(directory).sets, set, name), join(target, name), key, name);
  }
}

/** Adds the pictures that are missing. Those that are there already are the same. */
export async function unpackPictures(
  directory: string,
  set: string,
  key: KeyObject,
  mediaDirectory: string,
): Promise<Checked> {
  const { pictures } = await readManifest(directory, set);
  const lost = await failing(pictures, async (picture) => {
    const target = join(mediaDirectory, picture);
    if (await exists(target)) return;
    await mkdir(dirname(target), { recursive: true });
    await decryptFile(join(placesIn(directory).pictures, picture), target, key, picture);
    if ((await checksumOf(target)) !== basename(picture)) {
      await rm(target);
      throw new UnreadableBackup('The picture is not the one its name promises');
    }
  });
  return { pictures: pictures.length, lost };
}

/** One picture that cannot be read must not cost all others. */
async function failing(
  pictures: readonly string[],
  work: (picture: string) => Promise<void>,
): Promise<string[]> {
  const failed: string[] = [];
  for (const picture of pictures) {
    try {
      await work(picture);
    } catch (error) {
      if (!(error instanceof UnreadableBackup) && !isLost(error)) throw error;
      failed.push(picture);
    }
  }
  return failed;
}

function isLost(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function checksumOf(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), async (chunks: AsyncIterable<Buffer>) => {
    for await (const chunk of chunks) hash.update(chunk);
  });
  return hash.digest('hex');
}
