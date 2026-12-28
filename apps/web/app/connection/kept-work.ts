import type { Id } from '@zukumi/model';
import type { IDBPDatabase } from 'idb';
import { countPictures, expirePictures, forgetPictures } from '../media/browser-pictures';
import {
  countHiddenNotes,
  expireHiddenNotes,
  forgetHiddenNotes,
} from '../rounds/expiring-hidden-notes';
import { openDatabase, partOf, type QueueDatabase } from './browser-queue';
import { expireQueue } from './expire-queue';
import { Expiry } from './expiry';
import { dropLastWrite, lastWrites, removalIn } from './last-writes';
import { withDatabase } from './with-database';
import { withinTime } from './within-time';

/**
 * Number of changes, kept texts, pictures and hidden notes of a person that no server has, on all boards.
 * `null` if this browser does not tell, or not soon enough.
 */
export function countWaiting(person: Id): Promise<number | null> {
  return withinTime(countAll(person), null);
}

async function countAll(person: Id): Promise<number | null> {
  const counts = await Promise.allSettled([
    countChanges(person),
    countPictures(person),
    countHiddenNotes(person),
  ]);
  return counts.reduce<number | null>(
    (sum, count) => (sum === null || count.status === 'rejected' ? null : sum + count.value),
    0,
  );
}

function countChanges(person: Id): Promise<number> {
  return withDatabase(
    openDatabase,
    async (database) => {
      const stored = await database.getAllKeys('queue', partOf(person));
      const left = lastWrites(person).filter(({ key }) => key[2] === 'queue');
      // A copy may have arrived in both places.
      const places = new Set(stored.map(([, board, tab, place]) => [board, tab, place].join(' ')));
      for (const { key, value } of left) {
        const [, board, , tab, place] = key;
        const name = [board, tab, place].join(' ');
        const removed = removalIn(value);
        if (removed === undefined) places.add(name);
        else {
          const lying = await database.get('queue', [person, board, String(tab), Number(place)]);
          if (lying?.transaction.id === removed) places.delete(name);
        }
      }
      return places.size + (await countTexts(database, person));
    },
    0,
  );
}

async function countTexts(database: IDBPDatabase<QueueDatabase>, person: Id): Promise<number> {
  const stored = await database.getAllKeys('texts', partOf(person));
  const texts = new Set(stored.map(([, board, id]) => `${board} ${id}`));
  for (const { key, value } of lastWrites(person)) {
    const [, board, store, id] = key;
    if (store !== 'texts') continue;
    const name = `${board} ${String(id)}`;
    if (removalIn(value) === undefined) texts.add(name);
    else texts.delete(name);
  }
  return texts.size;
}

/** Removes everything this browser remembers of a person. Tells whether nothing is left. */
export async function forgetPerson(person: Id): Promise<boolean> {
  // Each on its own, so that one storage that fails does not keep the others from it.
  const removals = await Promise.allSettled([
    forgetChanges(person),
    forgetPictures(person),
    forgetHiddenNotes(person),
  ]);
  return removals.every(({ status }) => status === 'fulfilled');
}

async function forgetChanges(person: Id): Promise<void> {
  for (const { key } of lastWrites(person)) dropLastWrite(key);
  await withDatabase(
    openDatabase,
    async (database) => {
      const change = database.transaction(['queue', 'texts'], 'readwrite');
      await Promise.all([
        change.objectStore('queue').delete(partOf(person)),
        change.objectStore('texts').delete(partOf(person)),
        change.done,
      ]);
    },
    undefined,
  );
}

/**
 * Removes what others have left in this browser for too long. Answers the boards where own work of the
 * person has been waiting just as long, which nobody but them may give up.
 */
export async function expireKeptWork(person: Id, now: number): Promise<readonly Id[]> {
  const expiry = new Expiry(person, now);
  // Each on its own, so that one storage that fails does not keep the others from it.
  await Promise.allSettled([
    expireQueue(expiry),
    expirePictures(expiry),
    expireHiddenNotes(expiry),
  ]);
  return [...expiry.ownBoards];
}
