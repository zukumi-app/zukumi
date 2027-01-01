import { idSchema, richTextSchema, without, type Id } from '@zukumi/model';
import {
  hiddenNoteDraftSchema,
  noteOriginSchema,
  type HiddenNoteDraft,
} from '@zukumi/model/service';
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
import { tryLock } from '../connection/browser-queue';
import type { HiddenChange, HiddenStorage, StoredHiddenNote } from './hidden-storage';
import { isContinued, sortedOut, type Place, type StoredDraft } from './stored-drafts';

/**
 * Person, board and whoever writes the draft, so that two tabs never share a place. Drafts without a
 * known writer lie under the id of their note.
 */
type NoteKey = [Id, Id, Id];

/** Person and board. */
type Scope = readonly [Id, Id];

interface Database extends DBSchema {
  notes: { key: NoteKey; value: StoredDraft };
}

const storedSchema: z.ZodType<StoredDraft> = z.object({
  draft: hiddenNoteDraftSchema,
  wasSaved: z.boolean(),
  names: z.enum(['shown', 'withheld', 'anonymous']),
  createdAt: z.number(),
  addedAs: idSchema.nullable(),
  tab: idSchema.exactOptional(),
  sent: z.array(z.object({ version: z.int(), content: richTextSchema.nullable() })).exactOptional(),
  origin: noteOriginSchema.exactOptional(),
});

/** Opens what the tabs of this browser have written in hidden notes of a board. */
export async function openBrowserHiddenNotes(person: Id, board: Id): Promise<HiddenStorage> {
  const database = await openDatabase();
  const tab = crypto.randomUUID();
  const release = await tryLock(lockName([person, board], tab));
  return new TabDrafts({ database, scope: [person, board], tab, release });
}

interface TabDraftsNeeds {
  readonly database: IDBPDatabase<Database>;
  readonly scope: Scope;
  readonly tab: Id;
  /** Tells the others that the tab has closed. */
  readonly release: (() => void) | null;
}

/**
 * Keeps the latest version of each tab. Tabs may send the same one, the server saves it once. If two
 * have written in the same note, the server decides about one after the other.
 */
class TabDrafts implements HiddenStorage {
  readonly #needs: TabDraftsNeeds;
  readonly #last = new LastWrites();
  /** The draft of each note that is up to this tab. Another one may have saved a newer one. */
  readonly #held = new Map<Id, Place>();

  constructor(needs: TabDraftsNeeds) {
    this.#needs = needs;
  }

  async load(): Promise<StoredHiddenNote[]> {
    const { database, scope } = this.#needs;
    await takeOver(database, scope);
    const places = await readPlaces(database, scope);
    const open = await openTabs(places, scope);
    const isOpen = (owner: Id | undefined): boolean => owner !== undefined && open.has(owner);
    const { first, continued } = sortedOut(places, isOpen);
    await this.#forget(continued);
    const shared = first.filter(({ stored }) => isOpen(stored.tab));
    for (const place of shared) this.#held.set(place.stored.draft.id, place);
    const taken = await this.#take(first.filter((place) => !shared.includes(place)));
    return [...taken, ...shared.map(({ stored }) => without(stored, 'tab'))];
  }

  async left(): Promise<StoredHiddenNote[]> {
    const { database, scope, tab } = this.#needs;
    const places = await readPlaces(database, scope);
    const open = await openTabs(places, scope);
    // Without a name, the other tab may still be open.
    const isLeft = ({ stored: { tab: owner } }: Place): boolean =>
      owner === tab || (owner !== undefined && !open.has(owner));
    const { first } = sortedOut(places.filter(isLeft), () => false);
    return this.#take(first.filter(({ stored }) => !this.#held.has(stored.draft.id)));
  }

  async save({ put = [], remove = [] }: HiddenChange): Promise<void> {
    const { database, tab } = this.#needs;
    const change = database.transaction('notes', 'readwrite');
    const settled = remove.flatMap((id) => {
      const place = this.#held.get(id) ?? [];
      this.#held.delete(id);
      return place;
    });
    const added = put.map((note): Place => ({ place: placeOf(note), stored: { ...note, tab } }));
    for (const next of added) {
      const { id } = next.stored.draft;
      const before = this.#held.get(id);
      if (before !== undefined && isBehind(before, next)) settled.push(before);
      this.#held.set(id, next);
    }
    const writes = [
      ...settled.map((place) => this.#removalOf(place)),
      ...added.map(({ place, stored }) => ({ key: this.#writeKey(place), value: stored })),
    ];
    this.#last.begin(writes);
    await Promise.all([
      ...settled.map((place) => removeCovered(change.store, this.#key(place), place.stored.draft)),
      ...added.map((place) => change.store.put(place.stored, this.#key(place))),
      change.done,
    ]);
    this.#last.end(writes);
  }

  close(): void {
    this.#last.close();
    this.#needs.database.close();
    this.#needs.release?.();
  }

  /** From now on this tab sends them. Leaves out what another one has changed meanwhile. */
  async #take(places: readonly Place[]): Promise<StoredHiddenNote[]> {
    const { database, tab } = this.#needs;
    if (places.length === 0) return [];
    const change = database.transaction('notes', 'readwrite');
    const taken = await Promise.all(
      places.map(async (place) => {
        const { stored } = place;
        const current = await change.store.get(this.#key(place));
        if (current === undefined || current.tab !== stored.tab) return [];
        if (!isCovered(current, stored.draft)) return [];
        await change.store.put({ ...current, tab }, this.#key(place));
        // The person may have gone on writing in the note meanwhile.
        if (!this.#held.has(stored.draft.id)) this.#held.set(stored.draft.id, place);
        return [without(stored, 'tab')];
      }),
    );
    await change.done;
    return taken.flat();
  }

  async #forget(places: readonly Place[]): Promise<void> {
    if (places.length === 0) return;
    const change = this.#needs.database.transaction('notes', 'readwrite');
    await Promise.all([
      ...places.map((place) => removeCovered(change.store, this.#key(place), place.stored.draft)),
      change.done,
    ]);
  }

  #key({ place }: Place): NoteKey {
    return [...this.#needs.scope, place];
  }

  #writeKey(place: Id): WriteKey {
    return [...this.#needs.scope, 'hidden', place];
  }

  /** With the content, because another tab may have given another text the same number. */
  #removalOf({ place, stored: { draft } }: Place): LastWrite {
    const { version: removed, content } = draft;
    return { key: this.#writeKey(place), value: { removed, content } };
  }
}

function lockName([person, board]: Scope, tab: Id): string {
  return `zukumi-hidden/${person}/${board}/${tab}`;
}

function placeOf({ draft, origin }: StoredHiddenNote): Id {
  return origin?.writer ?? draft.id;
}

async function readPlaces(database: IDBPDatabase<Database>, scope: Scope): Promise<Place[]> {
  const { store, done } = database.transaction('notes');
  const range = partOf(...scope);
  const [keys, drafts] = await Promise.all([store.getAllKeys(range), store.getAll(range), done]);
  return keys.flatMap(([, , place], index) => {
    const stored = drafts[index];
    const isValid = stored !== undefined && storedSchema.safeParse(stored).success;
    return isValid ? [{ place, stored }] : [];
  });
}

/** Those that have written any of the drafts and are still open. */
async function openTabs(places: readonly Place[], scope: Scope): Promise<ReadonlySet<Id>> {
  const owners = new Set(places.flatMap(({ stored }) => stored.tab ?? []));
  const open = await Promise.all(
    [...owners].map(async (owner) => {
      const release = await tryLock(lockName(scope, owner));
      release?.();
      return release === null ? [owner] : [];
    }),
  );
  return new Set(open.flat());
}

/** Another tab may have gone on writing in the same place. */
async function removeCovered(
  store: Parameters<typeof applyRemoval>[0],
  key: NoteKey,
  draft: HiddenNoteDraft,
): Promise<void> {
  if (isCovered(await store.get(key), draft)) await store.delete(key);
}

/** Whether the draft lies elsewhere and is part of the next one. Older pages have named no writer. */
function isBehind(before: Place, next: Place): boolean {
  if (before.place === next.place) return false;
  return before.stored.origin === undefined || isContinued(before.stored, next.stored);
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
async function takeOver(database: IDBPDatabase<Database>, scope: Scope): Promise<void> {
  const left = copiesOf(...scope);
  if (left.length === 0) return;
  const change = database.transaction('notes', 'readwrite');
  for (const { key, value } of left) {
    await applyRemoval(change.store, key, value);
    const { data: note } = storedSchema.safeParse(value);
    if (note === undefined) continue;
    const place: NoteKey = [...scope, String(key[3])];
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
    get: (key: NoteKey) => Promise<StoredDraft | undefined>;
    delete: (key: NoteKey) => Promise<void>;
  },
  [person, board, , writer]: WriteKey,
  value: unknown,
): Promise<void> {
  const place: NoteKey = [person, board, String(writer)];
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
