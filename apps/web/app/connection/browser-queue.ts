import {
  idSchema,
  joinParts,
  richTextSchema,
  transactionSchema,
  type Id,
  type QueuedTransaction,
} from '@zukumi/model';
import { openDB, type DBSchema, type IDBPDatabase, type IDBPObjectStore } from 'idb';
import { z } from 'zod';
import {
  dropLastWrite,
  lastWrites,
  LastWrites,
  removalIn,
  type LastWrite,
  type WriteKey,
} from './last-writes';
import type { QueueChange, QueueStorage, StoredText } from './queue-storage';

/** Person, board, tab and place in the queue. */
type QueueKey = [Id, Id, Id, number];

export interface QueueDatabase extends DBSchema {
  queue: { key: QueueKey; value: QueuedTransaction };
  texts: { key: [Id, Id, Id]; value: StoredText };
}

const databaseName = 'zukumi';
const tabKey = 'zukumi-tab';
/** A page that is being reloaded needs a moment to give its lock back. */
const reloadTime = 1_000;

const ownTextSchema = z.object({
  object: idSchema,
  field: z.string(),
  content: richTextSchema,
  basis: z.string().exactOptional(),
});
const queuedSchema: z.ZodType<QueuedTransaction> = z.object({
  transaction: transactionSchema,
  base: z.object({ epoch: idSchema, seq: z.int().min(0) }),
  createdAt: z.number(),
  texts: z.array(ownTextSchema),
  conditional: z.boolean(),
  own: z.record(z.string(), z.int()),
});
const storedTextSchema = ownTextSchema.extend({ id: idSchema, cause: z.string(), at: z.number() });

/**
 * Keeps the queue in IndexedDB. Every tab has its own part and holds a lock on it, so that no other
 * tab sends the same changes. Parts without a lock belong to closed tabs and are taken over.
 */
export async function openBrowserQueue(person: Id, board: Id): Promise<QueueStorage> {
  const database = await openDatabase();
  const { tab, release } = await claimTab((id) => lockName(person, board, id));
  const places = new Map<Id, number>();
  const last = new LastWrites();
  let nextPlace = 0;
  const placeOf: PlaceInQueue = {
    take: (id) => {
      const place = places.get(id) ?? nextPlace++;
      places.set(id, place);
      return [person, board, tab, place];
    },
    leave: (id) => {
      const place = places.get(id);
      places.delete(id);
      return place === undefined ? null : [person, board, tab, place];
    },
  };

  return {
    async load() {
      const queued = await collectQueue(database, [person, board], tab, places);
      nextPlace = queued.length;
      await takeOverTexts(database, person, board);
      const texts = await database.getAll('texts', partOf(person, board));
      return { queued, texts: texts.filter(isStoredText) };
    },

    async save(changes: QueueChange) {
      const change = database.transaction(['queue', 'texts'], 'readwrite');
      const steps = [
        ...queueSteps(changes, change.objectStore('queue'), placeOf),
        ...textSteps(changes, change.objectStore('texts'), [person, board]),
      ];
      const writes = steps.map(({ write }) => write);
      last.begin(writes);
      await Promise.all([...steps.map(({ request }) => request), change.done]);
      last.end(writes);
    },

    close() {
      last.close();
      database.close();
      release();
    },
  };
}

interface PlaceInQueue {
  readonly take: (transaction: Id) => QueueKey;
  /** `null` for a change that has none. */
  readonly leave: (transaction: Id) => QueueKey | null;
}

/** A request to the database, and what it leaves behind for a page that goes away. */
interface Step {
  readonly request: Promise<unknown>;
  readonly write: LastWrite;
}

type Store<Name extends 'queue' | 'texts'> = Pick<
  IDBPObjectStore<QueueDatabase, ('queue' | 'texts')[], Name, 'readwrite'>,
  'put' | 'delete'
>;

function queueSteps(
  { put = [], remove = [] }: QueueChange,
  queue: Store<'queue'>,
  places: PlaceInQueue,
): Step[] {
  const removed = remove.flatMap((id) => {
    const place = places.leave(id);
    if (place === null) return [];
    const write = { key: writeKeyOf(place), value: { removed: id } };
    return [{ request: queue.delete(place), write }];
  });
  const kept = put.map((queued) => {
    const place = places.take(queued.transaction.id);
    const write = { key: writeKeyOf(place), value: queued };
    return { request: queue.put(queued, place), write };
  });
  return [...removed, ...kept];
}

function writeKeyOf([person, board, tab, place]: QueueKey): WriteKey {
  return [person, board, 'queue', tab, place];
}

function textSteps(
  { keep = [], forget = [] }: QueueChange,
  texts: Store<'texts'>,
  [person, board]: readonly [Id, Id],
): Step[] {
  return [
    ...keep.map((text): Step => {
      const write: LastWrite = { key: [person, board, 'texts', text.id], value: text };
      return { request: texts.put(text, [person, board, text.id]), write };
    }),
    ...forget.map((id): Step => {
      const write: LastWrite = { key: [person, board, 'texts', id], value: { removed: id } };
      return { request: texts.delete([person, board, id]), write };
    }),
  ];
}

/** Some browsers refuse with an exception instead of a rejected promise. */
export async function openDatabase(): Promise<IDBPDatabase<QueueDatabase>> {
  return openDB<QueueDatabase>(databaseName, 1, {
    upgrade(database) {
      database.createObjectStore('queue');
      database.createObjectStore('texts');
    },
  });
}

/** All keys that begin with the given parts. An array sorts after every string and number. */
export function partOf(...parts: Id[]): IDBKeyRange {
  return IDBKeyRange.bound(parts, [...parts, []]);
}

/** Joins the parts of closed tabs with the own one, oldest first, in a single step. */
async function collectQueue(
  database: IDBPDatabase<QueueDatabase>,
  scope: [Id, Id],
  tab: Id,
  places: Map<Id, number>,
): Promise<QueuedTransaction[]> {
  const keys = await database.getAllKeys('queue', partOf(...scope));
  const left = leftInQueue(...scope);
  const owners = [...keys.map(([, , owner]) => owner), ...left.map(({ owner }) => owner)];
  const others = [...new Set(owners)].filter((owner) => owner !== tab);
  const attempts = await Promise.allSettled(
    others.map(async (owner) => ({ owner, release: await tryLock(lockName(...scope, owner)) })),
  );
  const orphans = attempts.flatMap((attempt) =>
    attempt.status === 'fulfilled' && attempt.value.release !== null ? attempt.value : [],
  );
  try {
    const refused = attempts.find((attempt) => attempt.status === 'rejected');
    if (refused !== undefined) throw refused.reason;
    return await joinQueues(database, scope, tab, {
      places,
      left,
      orphans: orphans.map(({ owner }) => owner),
    });
  } finally {
    // Whoever comes next may take over what is still there.
    for (const { release } of orphans) release?.();
  }
}

/** What earlier tabs have left, and who of them is gone. */
interface LeftBehind {
  readonly places: Map<Id, number>;
  readonly left: ReturnType<typeof leftInQueue>;
  readonly orphans: readonly Id[];
}

async function joinQueues(
  database: IDBPDatabase<QueueDatabase>,
  scope: [Id, Id],
  tab: Id,
  { places, left, orphans }: LeftBehind,
): Promise<QueuedTransaction[]> {
  const change = database.transaction('queue', 'readwrite');
  const taken = [...orphans, tab];
  for (const { owner, key, value } of left) {
    if (taken.includes(owner)) await applyRemoval(change.store, key, value);
  }
  const found = await Promise.all(
    taken.map(async (owner) => {
      const stored = await change.store.getAll(partOf(...scope, owner));
      const own = left.flatMap(({ owner: from, queued }) =>
        from === owner && queued !== undefined ? [queued] : [],
      );
      return withLeft(
        stored.filter((item) => queuedSchema.safeParse(item).success),
        own,
      );
    }),
  );
  const parts = joinParts(found);
  const abandoned = parts
    .slice(0, -1)
    .flat()
    .toSorted((a, b) => a.createdAt - b.createdAt);
  const queued = [...abandoned, ...(parts.at(-1) ?? [])];
  await Promise.all(taken.map((owner) => change.store.delete(partOf(...scope, owner))));
  await Promise.all(
    queued.map((item, place) => {
      places.set(item.transaction.id, place);
      return change.store.put(item, [...scope, tab, place]);
    }),
  );
  await change.done;
  for (const { owner, key } of left) if (taken.includes(owner)) dropLastWrite(key);
  return queued;
}

/** Takes a change away that a page has given up on its way out, unless its place has gone to another. */
export async function applyRemoval(
  store: {
    get: (key: QueueKey) => Promise<QueuedTransaction | undefined>;
    delete: (key: QueueKey) => Promise<void>;
  },
  [person, board, , tab, place]: WriteKey,
  value: unknown,
): Promise<void> {
  const removed = removalIn(value);
  if (removed === undefined) return;
  const key: QueueKey = [person, board, String(tab), Number(place)];
  const stored = await store.get(key);
  if (stored?.transaction.id === removed) await store.delete(key);
}

/** What pages on their way out could only copy, in the order it was made. */
function leftInQueue(
  person: Id,
  board: Id,
): {
  key: WriteKey;
  value: unknown;
  owner: Id;
  place: number;
  queued: QueuedTransaction | undefined;
}[] {
  return lastWrites(person, board)
    .filter(({ key }) => key[2] === 'queue')
    .map(({ key, value }) => {
      const [, , , owner, place] = key;
      const { data: queued } = queuedSchema.safeParse(value);
      return { key, value, owner: String(owner), place: Number(place), queued };
    })
    .toSorted((a, b) => a.place - b.place);
}

/** A copy is at least as new as what is stored of the same change. */
function withLeft(
  stored: readonly QueuedTransaction[],
  left: readonly QueuedTransaction[],
): QueuedTransaction[] {
  const byId = new Map([...stored, ...left].map((item) => [item.transaction.id, item]));
  return [...byId.values()];
}

function isStoredText(value: unknown): value is StoredText {
  return storedTextSchema.safeParse(value).success;
}

/** Texts belong to no tab, so whoever comes first stores what earlier pages could only copy. */
async function takeOverTexts(
  database: IDBPDatabase<QueueDatabase>,
  person: Id,
  board: Id,
): Promise<void> {
  for (const { key, value } of lastWrites(person, board)) {
    if (key[2] !== 'texts') continue;
    if (removalIn(value) !== undefined)
      await database.delete('texts', [person, board, String(key[3])]);
    else if (isStoredText(value)) await database.put('texts', value, [person, board, value.id]);
    dropLastWrite(key);
  }
}

export function lockName(person: Id, board: Id, tab: Id): string {
  return `zukumi/${person}/${board}/${tab}`;
}

/** Keeps the id of a reloaded tab. A duplicated tab copies it, finds the lock taken and gets a new one. */
async function claimTab(nameFor: (tab: Id) => string): Promise<{ tab: Id; release: () => void }> {
  const known = sessionStorage.getItem(tabKey);
  if (known !== null) {
    const release = await tryLock(nameFor(known), reloadTime);
    if (release !== null) return { tab: known, release };
  }
  const tab = crypto.randomUUID();
  try {
    sessionStorage.setItem(tabKey, tab);
  } catch {
    // Without room this tab gets another id after a reload, and takes over its own part as if it came
    // from a closed tab.
  }
  const release = await tryLock(nameFor(tab));
  if (release === null) throw new Error('A new lock is already taken');
  return { tab, release };
}

/** Returns the function that gives the lock back, or `null` if someone else holds it. */
export function tryLock(name: string, patience = 0): Promise<(() => void) | null> {
  return new Promise((resolve, reject) => {
    const hold = (lock: Lock | null): Promise<void> | undefined => {
      if (lock === null) {
        resolve(null);
        return undefined;
      }
      return new Promise((release) => {
        resolve(release);
      });
    };
    const options =
      patience === 0 ? { ifAvailable: true } : { signal: AbortSignal.timeout(patience) };
    navigator.locks.request(name, options, hold).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'TimeoutError') resolve(null);
      else reject(error instanceof Error ? error : new Error('The lock failed'));
    });
  });
}
