import type { Id } from '@zukumi/model';
import type { IDBPDatabase } from 'idb';
import {
  applyRemoval,
  lockName,
  openDatabase,
  partOf,
  tryLock,
  type QueueDatabase,
} from './browser-queue';
import type { Expiry } from './expiry';
import { dropLastWrite, lastWrites, removalIn } from './last-writes';

/** Removes changes and texts of others that have been here for too long. */
export async function expireQueue(expiry: Expiry): Promise<void> {
  const database = await openDatabase();
  try {
    await expireChanges(database, expiry);
    await expireTexts(database, expiry);
  } finally {
    database.close();
  }
}

/** An open tab keeps its changes, because it numbers them itself. */
async function expireChanges(database: IDBPDatabase<QueueDatabase>, expiry: Expiry): Promise<void> {
  const copies = lastWrites().filter(({ key }) => key[2] === 'queue');
  const places = [
    ...(await database.getAllKeys('queue')),
    ...copies.map(({ key: [person, board, , tab] }) => [person, board, String(tab)] as const),
  ];
  const parts = new Map<string, [Id, Id, string]>(
    places.map(([person, board, tab]) => [lockName(person, board, tab), [person, board, tab]]),
  );
  for (const [name, part] of parts) {
    const [person, board] = part;
    if (expiry.isOwn(person)) {
      // Without the lock, or the own board could not take the part over right now.
      const stored = await database.getAll('queue', partOf(...part));
      const copied = copies.filter(({ key }) => key[0] === person && key[1] === board);
      for (const value of [...stored, ...copied.map((write) => write.value)]) {
        expiry.hasToGo(person, board, value);
      }
      continue;
    }
    const release = await tryLock(name);
    if (release === null) continue;
    try {
      await expirePart(database, part, expiry);
    } finally {
      release();
    }
  }
}

async function expirePart(
  database: IDBPDatabase<QueueDatabase>,
  [person, board, tab]: [Id, Id, Id],
  expiry: Expiry,
): Promise<void> {
  const copies = lastWrites(person, board).filter(
    ({ key }) => key[2] === 'queue' && key[3] === tab,
  );
  const change = database.transaction('queue', 'readwrite');
  const remove = async (): Promise<void> => {
    for (const { key, value } of copies) {
      await applyRemoval(change.store, key, value);
    }
    for await (const cursor of change.store.iterate(partOf(person, board, tab))) {
      if (expiry.hasToGo(person, board, cursor.value)) await cursor.delete();
    }
  };
  // Both at once, because a request that fails takes the transaction with it.
  await Promise.all([remove(), change.done]);
  for (const { key, value } of copies) {
    if (expiry.hasToGo(person, board, value)) dropLastWrite(key);
  }
}

async function expireTexts(database: IDBPDatabase<QueueDatabase>, expiry: Expiry): Promise<void> {
  const copies = lastWrites().filter(({ key }) => key[2] === 'texts');
  const change = database.transaction('texts', 'readwrite');
  const remove = async (): Promise<void> => {
    for (const { key, value } of copies) {
      const [person, board, , id] = key;
      if (removalIn(value) !== undefined && !expiry.isOwn(person)) {
        await change.store.delete([person, board, String(id)]);
      }
    }
    for await (const cursor of change.store) {
      const [person, board] = cursor.key;
      if (expiry.hasToGo(person, board, cursor.value)) await cursor.delete();
    }
  };
  await Promise.all([remove(), change.done]);
  for (const { key, value } of copies) {
    if (expiry.hasToGo(key[0], key[1], value)) dropLastWrite(key);
  }
}
