import { hiddenNoteDraftSchema, idSchema, type Id } from '@zukumi/model';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { z } from 'zod';
import type { Expiry } from '../connection/expiry';
import {
  dropLastWrite,
  lastWrites,
  LastWrites,
  removalIn,
  type LastWrite,
  type WriteKey,
} from '../connection/last-writes';
import { withDatabase } from '../connection/with-database';
import type { HiddenStorage, StoredHiddenNote } from './hidden-storage';

/** Person, board and note. */
type NoteKey = [Id, Id, Id];

interface Database extends DBSchema {
  notes: { key: NoteKey; value: StoredHiddenNote };
}

const storedSchema: z.ZodType<StoredHiddenNote> = z.object({
  draft: hiddenNoteDraftSchema,
  wasSaved: z.boolean(),
  names: z.enum(['shown', 'withheld', 'anonymous']),
  createdAt: z.number(),
  addedAs: idSchema.nullable(),
});

/** Keeps the latest version of each note. Tabs may send the same one, the server saves it once. */
export async function openBrowserHiddenNotes(person: Id, board: Id): Promise<HiddenStorage> {
  const database = await openDatabase();
  const last = new LastWrites();
  /** Versions this tab knows. Another one may have saved newer ones. */
  const versions = new Map<Id, number>();

  return {
    async load() {
      await takeOver(database, person, board);
      const stored = await database.getAll('notes', partOf(person, board));
      const notes = stored.filter((note) => storedSchema.safeParse(note).success);
      for (const { draft } of notes) versions.set(draft.id, draft.version);
      return notes;
    },

    async save({ put = [], remove = [] }) {
      const change = database.transaction('notes', 'readwrite');
      const requests = [
        ...put.map((note) => change.store.put(note, [person, board, note.draft.id])),
        ...remove.map((id) => change.store.delete([person, board, id])),
      ];
      const writes: LastWrite[] = [];
      for (const id of remove) {
        const removed = versions.get(id);
        if (removed === undefined) continue;
        writes.push({ key: [person, board, 'hidden', id], value: { removed } });
      }
      for (const note of put) {
        const { id, version } = note.draft;
        versions.set(id, version);
        writes.push({ key: [person, board, 'hidden', id], value: note });
      }
      last.begin(writes);
      await Promise.all([...requests, change.done]);
      last.end(writes);
    },

    close() {
      last.close();
      database.close();
    },
  };
}

/** Stores what earlier pages could only copy on their way out, unless a newer version is there. */
async function takeOver(database: IDBPDatabase<Database>, person: Id, board: Id): Promise<void> {
  const left = copiesOf(person, board);
  if (left.length === 0) return;
  const change = database.transaction('notes', 'readwrite');
  for (const { key, value } of left) {
    await applyRemoval(change.store, key, value);
    const { data: note } = storedSchema.safeParse(value);
    if (note === undefined) continue;
    const place: NoteKey = [person, board, note.draft.id];
    const stored = await change.store.get(place);
    if (stored === undefined || stored.draft.version <= note.draft.version) {
      await change.store.put(note, place);
    }
  }
  await change.done;
  for (const { key } of left) dropLastWrite(key);
}

/** Takes a note away that a page has given up on its way out, unless somebody has gone on with it. */
async function applyRemoval(
  store: {
    get(key: NoteKey): Promise<StoredHiddenNote | undefined>;
    delete(key: NoteKey): Promise<void>;
  },
  [person, board, , id]: WriteKey,
  value: unknown,
): Promise<void> {
  const place: NoteKey = [person, board, String(id)];
  if (isRemoved(await store.get(place), value)) await store.delete(place);
}

function isRemoved(stored: StoredHiddenNote | undefined, value: unknown): boolean {
  const removed = removalIn(value);
  return typeof removed === 'number' && stored !== undefined && stored.draft.version <= removed;
}

function copiesOf(person?: Id, board?: Id): ReturnType<typeof lastWrites> {
  return lastWrites(person, board).filter(({ key }) => key[2] === 'hidden');
}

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

/** Some browsers refuse with an exception instead of a rejected promise. */
async function openDatabase(): Promise<IDBPDatabase<Database>> {
  return openDB<Database>('zukumi-hidden-notes', 1, {
    upgrade(database) {
      database.createObjectStore('notes');
    },
  });
}

/** All keys that begin with the given parts. An array sorts after every string. */
function partOf(...parts: Id[]): IDBKeyRange {
  return IDBKeyRange.bound(parts, [...parts, []]);
}
