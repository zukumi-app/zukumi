import { vi } from 'vitest';
import { MemoryStore, type KeyRange, type StoredKey } from './memory-store';

type StoreName = 'queue' | 'texts' | 'notes';
/** Name, options and what to do while the lock is held. */
type LockRequest = [
  name: string,
  options: unknown,
  hold: (lock: object | null) => Promise<void> | undefined,
];

interface MemoryTransaction {
  /** Only there if the transaction is about a single store. */
  readonly store: MemoryStore | undefined;
  readonly objectStore: (name: StoreName) => MemoryStore;
  readonly done: Promise<void>;
}

/** What the database of the browser does for changes and texts, without a browser. */
export class MemoryDatabase {
  readonly queue = new MemoryStore();
  readonly texts = new MemoryStore();
  readonly notes = new MemoryStore();
  readonly close = vi.fn();

  getAllKeys(name: StoreName, range?: KeyRange): Promise<StoredKey[]> {
    return Promise.resolve(this[name].within(range).map(({ key }) => key));
  }

  getAll(name: StoreName, range?: KeyRange): Promise<unknown[]> {
    return this[name].getAll(range);
  }

  get(name: StoreName, key: StoredKey): Promise<unknown> {
    return this[name].get(key);
  }

  transaction(names: StoreName | readonly StoreName[]): MemoryTransaction {
    return {
      store: typeof names === 'string' ? this[names] : undefined,
      objectStore: (name) => this[name],
      done: Promise.resolve(),
    };
  }

  /** Everything that is left, without the values. */
  get keys(): string[] {
    return [...this.queue.within(), ...this.texts.within()].map(({ key }) => key.join(' '));
  }
}

interface StubbedStorage {
  /** Names of locks that somebody holds. */
  readonly locks: Set<string>;
  /** Leaves a copy as a page on its way out does. */
  readonly copy: (key: StoredKey, value: unknown) => void;
  /** The keys of all copies that are left. */
  readonly copies: () => string[];
}

/** The key a copy was stored under, after the prefix of its name. */
function keyOfCopy(name: string): string {
  const key: unknown = JSON.parse(name.slice(name.indexOf('/') + 1));
  if (!Array.isArray(key)) throw new Error('A copy is stored under something that is no key');
  return key.join(' ');
}

/** Puts copies, locks and key ranges of a browser in place. Answers how to look at them. */
export function stubBrowserStorage(): StubbedStorage {
  const stored: Record<string, string> = {};
  const methods = {
    getItem: (name: string) => stored[name] ?? null,
    setItem: (name: string, value: string) => {
      stored[name] = value;
    },
    removeItem: (name: string) => Reflect.deleteProperty(stored, name),
  };
  const locks = new Set<string>();
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('IDBKeyRange', { bound: (lower: StoredKey) => ({ lower }) });
  vi.stubGlobal(
    'localStorage',
    new Proxy(stored, { get: (...[, name]): unknown => Reflect.get(methods, name) }),
  );
  vi.stubGlobal('navigator', {
    locks: {
      request: async (...[name, , hold]: LockRequest) => {
        if (locks.has(name)) return hold(null);
        locks.add(name);
        await hold({ name });
        locks.delete(name);
      },
    },
  });
  return {
    locks,
    copy: (key, value) => {
      methods.setItem(`zukumi-leaving/${JSON.stringify(key)}`, JSON.stringify(value));
    },
    copies: () => Object.keys(stored).map(keyOfCopy),
  };
}
