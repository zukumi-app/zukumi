export type StoredKey = readonly (string | number)[];
interface StoredEntry {
  readonly key: StoredKey;
  readonly value: unknown;
}
export interface KeyRange {
  readonly lower: StoredKey;
}
type StoredEntries = AsyncGenerator<StoredEntry & { readonly delete: () => Promise<void> }>;

/** One store of a database in memory. Ranges only ever name the beginning of keys here. */
export class MemoryStore {
  readonly #entries = new Map<string, StoredEntry>();

  put(value: unknown, key: StoredKey): Promise<void> {
    this.#entries.set(JSON.stringify(key), { key, value });
    return Promise.resolve();
  }

  get(key: StoredKey): Promise<unknown> {
    return Promise.resolve(this.#entries.get(JSON.stringify(key))?.value);
  }

  getAll(range?: KeyRange): Promise<unknown[]> {
    return Promise.resolve(this.within(range).map(({ value }) => value));
  }

  getAllKeys(range?: KeyRange): Promise<StoredKey[]> {
    return Promise.resolve(this.within(range).map(({ key }) => key));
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

  async *iterate(range?: KeyRange): StoredEntries {
    for (const entry of await Promise.resolve(this.within(range))) {
      yield { ...entry, delete: () => this.delete(entry.key) };
    }
  }

  [Symbol.asyncIterator](): StoredEntries {
    return this.iterate();
  }
}
