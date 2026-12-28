import { idSchema, type Id } from '@zukumi/model';
import { hiddenNoteDraftSchema, type HiddenNoteDraft } from '@zukumi/model/service';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { z } from 'zod';
import {
  dropLastWrite,
  lastWrites,
  LastWrites,
  removalIn,
  type LastWrite,
  type WriteKey,
} from '../connection/last-writes';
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
  /** Drafts this tab knows. Another one may have saved newer ones, or others under the same number. */
  const known = new Map<Id, HiddenNoteDraft>();

  return {
    async load() {
      await takeOver(database, person, board);
      const stored = await database.getAll('notes', partOf(person, board));
      const notes = stored.filter((note) => storedSchema.safeParse(note).success);
      for (const { draft } of notes) known.set(draft.id, draft);
      return notes;
    },

    async save({ put = [], remove = [] }) {
      const change = database.transaction('notes', 'readwrite');
      const requests = [
        ...put.map((note) => change.store.put(note, [person, board, note.draft.id])),
        // Another tab may have gone on writing in the same note.
        ...remove.map(async (id) => {
          const place: NoteKey = [person, board, id];
          if (isCovered(await change.store.get(place), known.get(id))) {
            await change.store.delete(place);
          }
        }),
      ];
      const writes: LastWrite[] = [];
      for (const id of remove) {
        const settled = known.get(id);
        if (settled === undefined) continue;
        // With the content, because another tab may have given another text the same number.
        const { version: removed, content } = settled;
        writes.push({ key: [person, board, 'hidden', id], value: { removed, content } });
      }
      for (const note of put) {
        const { id } = note.draft;
        known.set(id, note.draft);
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

/** Whether nothing is lost by removing the stored note once the given draft is settled. */
function isCovered(
  stored: StoredHiddenNote | undefined,
  settled: { readonly version: number; readonly content?: unknown } | undefined,
): boolean {
  if (stored === undefined || settled === undefined) return false;
  const { draft } = stored;
  if (draft.version !== settled.version) return draft.version < settled.version;
  return JSON.stringify(draft.content) === JSON.stringify(settled.content);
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

/** Takes a note away up to the version that is meant, unless somebody has gone on with it. */
export async function applyRemoval(
  store: {
    get: (key: NoteKey) => Promise<StoredHiddenNote | undefined>;
    delete: (key: NoteKey) => Promise<void>;
  },
  [person, board, , id]: WriteKey,
  value: unknown,
): Promise<void> {
  const place: NoteKey = [person, board, String(id)];
  if (isRemoved(await store.get(place), value)) await store.delete(place);
}

export function isRemoved(stored: StoredHiddenNote | undefined, value: unknown): boolean {
  const version = removalIn(value);
  if (typeof version !== 'number') return false;
  // A copy without content only counts for earlier versions.
  return isCovered(stored, { version, content: contentIn(value) });
}

function contentIn(value: unknown): unknown {
  return typeof value === 'object' && value !== null && 'content' in value
    ? value.content
    : undefined;
}

export function copiesOf(person?: Id, board?: Id): ReturnType<typeof lastWrites> {
  return lastWrites(person, board).filter(({ key }) => key[2] === 'hidden');
}

/** Some browsers refuse with an exception instead of a rejected promise. */
export async function openDatabase(): Promise<IDBPDatabase<Database>> {
  return openDB<Database>('zukumi-hidden-notes', 1, {
    upgrade(database) {
      database.createObjectStore('notes');
    },
  });
}

/** All keys that begin with the given parts. An array sorts after every string. */
export function partOf(...parts: Id[]): IDBKeyRange {
  return IDBKeyRange.bound(parts, [...parts, []]);
}
