import type { Id } from '@zukumi/model';

/** Person, board, store and place in it. */
export type WriteKey = readonly [Id, Id, 'queue' | 'texts' | 'hidden', ...(string | number)[]];

export interface LastWrite {
  readonly key: WriteKey;
  readonly value: unknown;
}

/**
 * Stands for something that is gone. It names the change or version that was meant, because by the
 * next time something else may lie in the same place.
 */
export interface Removal {
  readonly removed: Id | number;
}

export function removalIn(value: unknown): Removal['removed'] | undefined {
  if (typeof value !== 'object' || value === null || !('removed' in value)) return undefined;
  const { removed } = value;
  return typeof removed === 'string' || typeof removed === 'number' ? removed : undefined;
}

const prefix = 'zukumi-leaving/';

/**
 * Browsers end a page together with its open transactions. What IndexedDB has not confirmed when the
 * page goes away is therefore copied to the storage that writes at once.
 */
export class LastWrites {
  /** What was saved together, in the order of the saving, and what of it still needs a copy. */
  readonly #open = new Map<readonly LastWrite[], readonly LastWrite[]>();
  readonly #copyAll = (): void => {
    if (document.visibilityState !== 'hidden') return;
    for (const writes of this.#open.values()) copy(writes);
  };

  constructor() {
    document.addEventListener('visibilitychange', this.#copyAll);
  }

  begin(writes: readonly LastWrite[]): void {
    this.#open.set(writes, writes);
    if (document.visibilityState === 'hidden') copy(writes);
  }

  /** IndexedDB has them. What was saved later in the same place goes on waiting. */
  end(writes: readonly LastWrite[]): void {
    const done = new Set(writes.map(({ key }) => nameOf(key)));
    for (const [group, open] of this.#open) {
      if (group === writes) break;
      // It works in order, so an earlier group has failed, and what it held here is outdated.
      this.#open.set(
        group,
        open.filter(({ key }) => !done.has(nameOf(key))),
      );
    }
    this.#open.delete(writes);
    const waiting = new Set([...this.#open.values()].flat().map(({ key }) => nameOf(key)));
    for (const { key } of writes) if (!waiting.has(nameOf(key))) dropLastWrite(key);
  }

  close(): void {
    document.removeEventListener('visibilitychange', this.#copyAll);
  }
}

/** Copies earlier pages have left: for one board, for all of a person, or for everybody. */
export function lastWrites(person?: Id, board?: Id): LastWrite[] {
  return Object.keys(localStorage)
    .filter((name) => name.startsWith(prefix))
    .flatMap((name) => {
      // Only this module writes under the prefix.
      const key: unknown = JSON.parse(name.slice(prefix.length));
      if (!isWriteKey(key)) return [];
      const isWanted =
        (person === undefined || key[0] === person) && (board === undefined || key[1] === board);
      const text = isWanted ? localStorage.getItem(name) : null;
      if (text === null) return [];
      const value: unknown = JSON.parse(text);
      return [{ key, value }];
    });
}

function isWriteKey(key: unknown): key is WriteKey {
  if (!Array.isArray(key)) return false;
  const parts: readonly unknown[] = key;
  const [person, board, store, ...place] = parts;
  return (
    typeof person === 'string' &&
    typeof board === 'string' &&
    (store === 'queue' || store === 'texts' || store === 'hidden') &&
    place.every((part) => typeof part === 'string' || typeof part === 'number')
  );
}

export function dropLastWrite(key: WriteKey): void {
  localStorage.removeItem(nameOf(key));
}

function nameOf(key: WriteKey): string {
  return prefix + JSON.stringify(key);
}

/** Something may only count as gone once what was saved together with it is safe. */
function copy(writes: readonly LastWrite[]): void {
  const isRemoval = ({ value }: LastWrite): boolean => removalIn(value) !== undefined;
  const areSafe = writes.filter((write) => !isRemoval(write)).map(copyOne);
  if (!areSafe.every(Boolean)) return;
  for (const removal of writes.filter(isRemoval)) copyOne(removal);
}

function copyOne({ key, value }: LastWrite): boolean {
  try {
    localStorage.setItem(nameOf(key), JSON.stringify(value));
    return true;
  } catch {
    // Too large for a copy. IndexedDB is still writing it and reports its own failures.
    return false;
  }
}
