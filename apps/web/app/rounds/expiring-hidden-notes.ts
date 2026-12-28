import type { Id } from '@zukumi/model';
import type { Expiry } from '../connection/expiry';
import { dropLastWrite, removalIn } from '../connection/last-writes';
import { withDatabase } from '../connection/with-database';
import { applyRemoval, isRemoved, copiesOf, openDatabase, partOf } from './browser-hidden-notes';

/** Number of hidden notes of a person that no server has, on all boards. */
export function countHiddenNotes(person: Id): Promise<number> {
  return withDatabase(
    openDatabase,
    async (database) => {
      const keys = await database.getAllKeys('notes', partOf(person));
      // A copy may have arrived in both places.
      const notes = new Set(keys.map(([, board, note]) => `${board} ${note}`));
      for (const { key, value } of copiesOf(person)) {
        const [, board, , id] = key;
        const name = `${board} ${String(id)}`;
        if (removalIn(value) === undefined) notes.add(name);
        else if (isRemoved(await database.get('notes', [person, board, String(id)]), value))
          notes.delete(name);
      }
      return notes.size;
    },
    0,
  );
}

export async function forgetHiddenNotes(person: Id): Promise<void> {
  for (const { key } of copiesOf(person)) dropLastWrite(key);
  await withDatabase(
    openDatabase,
    (database) => database.delete('notes', partOf(person)),
    undefined,
  );
}

/** Removes hidden notes of others that have been here for too long. */
export function expireHiddenNotes(expiry: Expiry): Promise<void> {
  return withDatabase(
    openDatabase,
    async (database) => {
      const copies = copiesOf();
      const change = database.transaction('notes', 'readwrite');
      for (const { key, value } of copies) {
        if (!expiry.isOwn(key[0])) await applyRemoval(change.store, key, value);
      }
      for await (const cursor of change.store) {
        const [person, board] = cursor.key;
        if (expiry.hasToGo(person, board, cursor.value)) await cursor.delete();
      }
      await change.done;
      for (const { key, value } of copies) {
        if (expiry.hasToGo(key[0], key[1], value)) dropLastWrite(key);
      }
    },
    undefined,
  );
}
