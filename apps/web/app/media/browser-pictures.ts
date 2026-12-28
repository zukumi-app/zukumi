import type { Id } from '@zukumi/model';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Expiry } from '../connection/expiry';
import { withDatabase } from '../connection/with-database';
import type { PictureStorage, WaitingPicture } from './waiting-picture';

/** Person, board and picture. */
type PictureKey = [Id, Id, Id];

/** Plain bytes, because WebKit cannot store files. */
interface StoredPicture extends Omit<WaitingPicture, 'blob'> {
  readonly bytes: ArrayBuffer;
  readonly type: string;
}

interface Database extends DBSchema {
  pictures: { key: PictureKey; value: StoredPicture };
}

/**
 * Keeps waiting pictures in IndexedDB. Whoever takes care of one holds a lock on it. The others wait
 * for that lock and take over when the tab is closed.
 */
export async function openBrowserPictures(person: Id, board: Id): Promise<PictureStorage> {
  const database = await openDatabase();
  const locks = pictureLocks();

  return {
    async load(found): Promise<void> {
      const waiting = await database.getAll('pictures', partOf(person, board));
      const inOrder = waiting.toSorted((a, b) => a.addedAt - b.addedAt);
      await Promise.all(
        inOrder.map(async ({ media }) => {
          await locks.claim(media);
          // The other tab may have finished it in the meantime.
          const stored = await database.get('pictures', [person, board, media]);
          if (stored === undefined) {
            locks.release(media);
            return;
          }
          const { bytes, type, ...picture } = stored;
          found({ ...picture, blob: new Blob([bytes], { type }) });
        }),
      );
    },

    async save({ blob, ...picture }): Promise<void> {
      await locks.claim(picture.media);
      const stored = { ...picture, bytes: await blob.arrayBuffer(), type: blob.type };
      await database.put('pictures', stored, [person, board, picture.media]);
    },

    async remember(media, refused): Promise<void> {
      const change = database.transaction('pictures', 'readwrite');
      const key: PictureKey = [person, board, media];
      const stored = await change.store.get(key);
      if (stored !== undefined) await change.store.put({ ...stored, refused }, key);
      await change.done;
    },

    async has(media): Promise<boolean> {
      return (await database.count('pictures', [person, board, media])) > 0;
    },

    async remove(media): Promise<void> {
      await database.delete('pictures', [person, board, media]);
      locks.release(media);
    },

    close(): void {
      locks.close();
      database.close();
    },
  };
}

interface PictureLocks {
  /** Settles once the lock is there. Never does so if the storage is closed before. */
  claim: (media: Id) => Promise<void>;
  release: (media: Id) => void;
  /** Gives up what is held and no longer waits for the rest. */
  close: () => void;
}

function pictureLocks(): PictureLocks {
  const closing = new AbortController();
  const held = new Map<Id, () => void>();

  function claim(media: Id): Promise<void> {
    return new Promise((resolve, reject) => {
      navigator.locks
        .request(`zukumi-picture/${media}`, { signal: closing.signal }, () => {
          resolve();
          return new Promise<void>((letGo) => {
            held.set(media, letGo);
          });
        })
        .catch((error: unknown) => {
          if (!closing.signal.aborted)
            reject(error instanceof Error ? error : new Error('No lock'));
        });
    });
  }

  function release(media: Id): void {
    held.get(media)?.();
    held.delete(media);
  }

  return {
    claim,
    release,
    close: () => {
      closing.abort();
      for (const media of held.keys()) release(media);
    },
  };
}

/** Number of pictures of a person that no server has, on all boards. */
export function countPictures(person: Id): Promise<number> {
  return withDatabase(openDatabase, (database) => database.count('pictures', partOf(person)), 0);
}

export function forgetPictures(person: Id): Promise<void> {
  return withDatabase(
    openDatabase,
    (database) => database.delete('pictures', partOf(person)),
    undefined,
  );
}

/** Removes pictures of others that have been here for too long. */
export function expirePictures(expiry: Expiry): Promise<void> {
  return withDatabase(
    openDatabase,
    async (database) => {
      const change = database.transaction('pictures', 'readwrite');
      for await (const cursor of change.store) {
        const [person, board] = cursor.key;
        if (expiry.hasToGo(person, board, cursor.value)) await cursor.delete();
      }
      await change.done;
    },
    undefined,
  );
}

/** Some browsers refuse with an exception instead of a rejected promise. */
async function openDatabase(): Promise<IDBPDatabase<Database>> {
  return openDB<Database>('zukumi-pictures', 1, {
    upgrade(database): void {
      database.createObjectStore('pictures');
    },
  });
}

/** All keys that begin with the given parts. An array sorts after every string. */
function partOf(...parts: Id[]): IDBKeyRange {
  return IDBKeyRange.bound(parts, [...parts, []]);
}
