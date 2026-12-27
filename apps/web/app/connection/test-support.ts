import type {
  BoardDocument,
  ClientMessage,
  Id,
  QueuedTransaction,
  TransactionRule,
  WritableProps,
} from '@zukumi/model';
import {
  createSimulation,
  type BoardSimulation,
  type SimulatedConnection,
  type SimulatedPerson,
} from '@zukumi/model/testing';
import { vi } from 'vitest';
import { BoardSession, type SessionEvents, type SessionPorts } from './board-session';
import type { FinalReason, OpenSocket } from './live-connection';
import { ServerClock } from '../workshop/server-clock';
import type { HiddenStorage, StoredHiddenNote } from '../rounds/hidden-storage';
import type { QueueStorage, StoredText } from './queue-storage';

let nextId = 0;

export function newId(): Id {
  nextId += 1;
  return `00000000-0000-4000-8000-${nextId.toString(16).padStart(12, '0')}`;
}

export const mira: SimulatedPerson = {
  account: newId(),
  name: 'Mira',
  color: 'ocean',
  right: 'edit',
};
export const jonas: SimulatedPerson = {
  account: newId(),
  name: 'Jonas',
  color: 'copper',
  right: 'edit',
};

export function noteProps(change: Partial<WritableProps<'note'>> = {}): WritableProps<'note'> {
  return { x: 0, y: 0, order: 'V00000', format: 'normal', scale: 1, color: 'straw', ...change };
}

/** The simulated server behind a network with delay, which can also fail. */
export class TestServer {
  readonly board: BoardSimulation = createSimulation({
    now: () => Date.now(),
    newId,
    rules: () => this.rules,
  });
  /** What the server refuses besides missing rights. */
  rules: readonly TransactionRule[] = [];
  isReachable = true;
  /** Answers are lost, although the server has done its work. */
  losesAnswers = false;
  /** Milliseconds between two moments in which a new connection passes on what it has. */
  latency = 20;
  readonly #open = new Set<() => void>();

  socketFor(person: SimulatedPerson, instance: number): OpenSocket {
    return (events) => {
      let connection: SimulatedConnection | null = null;
      const close = () => {
        if (!this.#open.delete(close)) return;
        connection?.close();
        connection = null;
        events.closed();
      };
      const drain = () => {
        if (connection === null) return;
        for (let next = connection.deliverToBrowser(); next !== null;) {
          if (!this.losesAnswers) events.received(JSON.stringify(next));
          // Handling a message may have closed the connection.
          next = (connection as SimulatedConnection | null)?.deliverToBrowser() ?? null;
        }
      };
      this.#open.add(close);
      setTimeout(() => {
        if (!this.isReachable) {
          close();
          return;
        }
        connection = this.board.connect(instance, person);
        events.opened();
      }, this.latency);
      const pulse = setInterval(() => {
        if (!this.#open.has(close)) {
          clearInterval(pulse);
          return;
        }
        while (connection?.deliverToServer() === true);
        this.board.synchronise(0);
        this.board.synchronise(1);
        drain();
      }, this.latency);
      return {
        send: (text) => {
          connection?.send(JSON.parse(text) as ClientMessage);
        },
        close,
      };
    };
  }

  loadDocument(): Promise<BoardDocument> {
    return this.isReachable
      ? Promise.resolve(this.board.document())
      : Promise.reject(new Error('unreachable'));
  }

  /** Cuts all connections. New ones fail until the network is back. */
  disconnect(): void {
    this.isReachable = false;
    for (const close of [...this.#open]) close();
  }
}

/** Behaves like the storage of the browser and survives a session. */
export class MemoryQueue implements QueueStorage {
  readonly queued = new Map<Id, QueuedTransaction>();
  readonly texts = new Map<Id, StoredText>();

  load(): ReturnType<QueueStorage['load']> {
    return Promise.resolve({ queued: [...this.queued.values()], texts: [...this.texts.values()] });
  }

  save({ put = [], remove = [], keep = [], forget = [] }: Parameters<QueueStorage['save']>[0]) {
    for (const id of remove) this.queued.delete(id);
    for (const item of put) this.queued.set(item.transaction.id, structuredClone(item));
    for (const text of keep) this.texts.set(text.id, text);
    for (const id of forget) this.texts.delete(id);
    return Promise.resolve();
  }

  close(): void {
    // Nothing to give back.
  }
}

export class MemoryHiddenNotes implements HiddenStorage {
  readonly notes = new Map<Id, StoredHiddenNote>();

  load(): Promise<StoredHiddenNote[]> {
    return Promise.resolve([...this.notes.values()]);
  }

  save({ put = [], remove = [] }: Parameters<HiddenStorage['save']>[0]): Promise<void> {
    for (const note of put) this.notes.set(note.draft.id, structuredClone(note));
    for (const id of remove) this.notes.delete(id);
    return Promise.resolve();
  }

  close(): void {
    // Nothing to give back.
  }
}

export interface TestTab {
  readonly session: BoardSession;
  readonly events: { [Name in keyof SessionEvents]: ReturnType<typeof vi.fn<SessionEvents[Name]>> };
  readonly queue: MemoryQueue;
  readonly hiddenNotes: MemoryHiddenNotes;
}

interface TabOptions {
  readonly person?: SimulatedPerson;
  readonly instance?: number;
  readonly queue?: MemoryQueue;
  readonly hiddenNotes?: MemoryHiddenNotes;
  readonly refusal?: FinalReason;
  readonly ports?: Partial<SessionPorts>;
  /** Listens in addition to the recorded events. */
  readonly events?: SessionEvents;
}

export async function openTab(server: TestServer, options: TabOptions = {}): Promise<TestTab> {
  const tab = await startTab(server, options);
  await vi.dynamicImportSettled();
  return tab;
}

/** As soon as the board is there, while code for later is still loading. */
export async function startTab(server: TestServer, options: TabOptions = {}): Promise<TestTab> {
  const { person = mira, instance = 0, queue = new MemoryQueue(), refusal = null, ports } = options;
  const { hiddenNotes = new MemoryHiddenNotes() } = options;
  let history: string | undefined;
  const events = {
    loaded: vi.fn<SessionEvents['loaded']>(options.events?.loaded),
    changed: vi.fn<SessionEvents['changed']>(options.events?.changed),
    stepped: vi.fn<SessionEvents['stepped']>(options.events?.stepped),
    stateChanged: vi.fn<SessionEvents['stateChanged']>(options.events?.stateChanged),
    othersChanged: vi.fn<SessionEvents['othersChanged']>(options.events?.othersChanged),
    boardChanged: vi.fn<SessionEvents['boardChanged']>(options.events?.boardChanged),
    workshopMessage: vi.fn<SessionEvents['workshopMessage']>(options.events?.workshopMessage),
    talkMessage: vi.fn<SessionEvents['talkMessage']>(options.events?.talkMessage),
    rejected: vi.fn<SessionEvents['rejected']>(options.events?.rejected),
    pictureMissing: vi.fn<SessionEvents['pictureMissing']>(options.events?.pictureMissing),
    hidden: vi.fn<SessionEvents['hidden']>(options.events?.hidden),
    addedOpenly: vi.fn<SessionEvents['addedOpenly']>(options.events?.addedOpenly),
    placed: vi.fn<SessionEvents['placed']>(options.events?.placed),
    revealed: vi.fn<SessionEvents['revealed']>(options.events?.revealed),
    unnamed: vi.fn<SessionEvents['unnamed']>(options.events?.unnamed),
    storageFailed: vi.fn<SessionEvents['storageFailed']>(options.events?.storageFailed),
  };
  const session = new BoardSession(
    {
      person: person.account,
      storage: queue,
      hiddenStorage: hiddenNotes,
      openSocket: server.socketFor(person, instance),
      loadDocument: () => server.loadDocument(),
      loadHiding: () => import('../rounds/hidden-writing'),
      askAgain: () => Promise.reject(new Error('Nobody expects a missing part')),
      explainRefusal: () => Promise.resolve(refusal),
      historyStore: {
        read: () => history,
        write: (serialize) => {
          history = serialize(Infinity);
        },
        writeNow: (serialize) => {
          history = serialize(Infinity);
        },
        close: () => undefined,
      },
      clock: new ServerClock(),
      newId,
      random: () => 1,
      ...ports,
    },
    events,
    person.right,
  );
  await session.start();
  return { session, events, queue, hiddenNotes };
}

/** Lets the network, the storage and all timers work for a while. */
export function pass(milliseconds = 200): Promise<unknown> {
  return vi.advanceTimersByTimeAsync(milliseconds);
}

type StoredKey = readonly (string | number)[];
interface StoredEntry {
  readonly key: StoredKey;
  readonly value: unknown;
}
interface KeyRange {
  readonly lower: StoredKey;
}

/** One store of a database in memory. Ranges only ever name the beginning of keys here. */
class MemoryStore {
  readonly #entries = new Map<string, StoredEntry>();

  put(value: unknown, key: StoredKey): Promise<void> {
    this.#entries.set(JSON.stringify(key), { key, value });
    return Promise.resolve();
  }

  get(key: StoredKey): Promise<unknown> {
    return Promise.resolve(this.#entries.get(JSON.stringify(key))?.value);
  }

  delete(what: StoredKey | KeyRange): Promise<void> {
    const keys = 'lower' in what ? this.within(what).map(({ key }) => key) : [what];
    for (const key of keys) this.#entries.delete(JSON.stringify(key));
    return Promise.resolve();
  }

  within(range?: KeyRange): StoredEntry[] {
    return [...this.#entries.values()].filter(({ key }) =>
      (range?.lower ?? []).every((part, index) => part === key[index]),
    );
  }

  async *iterate(range?: KeyRange) {
    for (const entry of await Promise.resolve(this.within(range))) {
      yield { ...entry, delete: () => this.delete(entry.key) };
    }
  }

  [Symbol.asyncIterator]() {
    return this.iterate();
  }
}

/** What the database of the browser does for changes and texts, without a browser. */
export class MemoryDatabase {
  readonly queue = new MemoryStore();
  readonly texts = new MemoryStore();
  readonly close = vi.fn();

  getAllKeys(name: 'queue' | 'texts', range?: KeyRange): Promise<StoredKey[]> {
    return Promise.resolve(this[name].within(range).map(({ key }) => key));
  }

  getAll(name: 'queue' | 'texts', range?: KeyRange): Promise<unknown[]> {
    return Promise.resolve(this[name].within(range).map(({ value }) => value));
  }

  get(name: 'queue' | 'texts', key: StoredKey): Promise<unknown> {
    return this[name].get(key);
  }

  transaction(names: 'queue' | 'texts' | readonly ('queue' | 'texts')[]) {
    return {
      store: typeof names === 'string' ? this[names] : undefined,
      objectStore: (name: 'queue' | 'texts') => this[name],
      done: Promise.resolve(),
    };
  }

  /** Everything that is left, without the values. */
  get keys(): string[] {
    return [...this.queue.within(), ...this.texts.within()].map(({ key }) => key.join(' '));
  }
}

/** Puts copies, locks and key ranges of a browser in place. Answers how to look at them. */
export function stubBrowserStorage() {
  const stored: Record<string, string> = {};
  const methods = {
    getItem: (name: string) => stored[name] ?? null,
    setItem: (name: string, value: string) => {
      stored[name] = value;
    },
    removeItem: (name: string) => Reflect.deleteProperty(stored, name),
  };
  /** Names of locks that somebody holds. */
  const locks = new Set<string>();
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('IDBKeyRange', { bound: (lower: StoredKey) => ({ lower }) });
  vi.stubGlobal(
    'localStorage',
    new Proxy(stored, { get: (_target, name) => methods[name as keyof typeof methods] }),
  );
  vi.stubGlobal('navigator', {
    locks: {
      request: async (
        name: string,
        _options: unknown,
        hold: (lock: object | null) => Promise<void> | undefined,
      ) => {
        if (locks.has(name)) return hold(null);
        locks.add(name);
        await hold({ name });
        locks.delete(name);
      },
    },
  });
  return {
    locks,
    /** Leaves a copy as a page on its way out does. */
    copy: (key: StoredKey, value: unknown) => {
      methods.setItem(`zukumi-leaving/${JSON.stringify(key)}`, JSON.stringify(value));
    },
    copies: () =>
      Object.keys(stored).map((name) =>
        (JSON.parse(name.slice(name.indexOf('/') + 1)) as StoredKey).join(' '),
      ),
  };
}
