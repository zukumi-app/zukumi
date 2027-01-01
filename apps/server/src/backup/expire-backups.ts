import { rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { backupSets, namesIn, placesIn, readManifest, type BackupSet } from './backup-set.ts';
import { exists } from './dump-request.ts';

const dayMs = 24 * 60 * 60_000;
/** The copy on another machine may take five more days to notice, which makes 35. */
const backupsKeptMs = 30 * dayMs;
/** For so long every backup stays. After that, the last one of each day is enough. */
const everyBackupKeptMs = 2 * dayMs;
/** Longer than any backup, so that each can be brought up to date. */
const changesKeptMs = 40 * dayMs;

export interface Expired {
  readonly sets: number;
  readonly pictures: number;
}

/**
 * Deletes what is older than promised. The newest set stays in any case, because an old backup is
 * better than none. Pictures go with the last set that names them. Nothing may be written meanwhile.
 * While an update has not ended, every backup stays for the whole time, because one is needed to go back.
 */
export async function expireBackups(directory: string, now: Date): Promise<Expired> {
  const places = placesIn(directory);
  const sets = await backupSets(directory);
  const isUpdating = await exists(join(directory, '.update', 'state'));
  const old = expired(sets, now, isUpdating);
  for (const { name } of old) await rm(join(places.sets, name), { recursive: true });

  const needed = new Set<string>();
  for (const set of sets.filter((each) => !old.includes(each))) {
    // If one cannot be read, this fails before any picture is lost.
    for (const picture of (await readManifest(directory, set.name)).pictures) needed.add(picture);
  }
  // Without any set, nobody knows yet what the pictures belong to.
  const pictures = sets.length === 0 ? 0 : await deletePictures(places.pictures, needed);

  for (const name of await namesIn(places.changes)) {
    const day = new Date(name.replace(/\.jsonl$/, ''));
    // The whole day has to be over.
    if (now.getTime() - day.getTime() > changesKeptMs + dayMs) await rm(join(places.changes, name));
  }
  return { sets: old.length, pictures };
}

/** From old to new, like the sets given. */
function expired(sets: readonly BackupSet[], now: Date, isUpdating: boolean): BackupSet[] {
  const dayOf = ({ startedAt }: BackupSet): string => startedAt.toISOString().slice(0, 10);
  const lastOfDay = new Set(new Map(sets.map((set) => [dayOf(set), set])).values());
  const newest = sets.at(-1);
  return sets.filter((set) => {
    const age = now.getTime() - set.startedAt.getTime();
    if (set === newest || age <= everyBackupKeptMs) return false;
    return age > backupsKeptMs || !(isUpdating || lastOfDay.has(set));
  });
}

/** Also what an interruption has left unfinished. Returns the number of deleted files. */
async function deletePictures(directory: string, needed: ReadonlySet<string>): Promise<number> {
  let deleted = 0;
  for (const board of await namesIn(directory)) {
    const names = await namesIn(join(directory, board));
    const unused = names.filter((name) => !needed.has(`${board}/${name}`));
    for (const name of unused) await rm(join(directory, board, name));
    if (unused.length === names.length) await rmdir(join(directory, board));
    deleted += unused.length;
  }
  return deleted;
}
