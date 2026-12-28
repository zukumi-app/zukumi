import type { Id } from './base.ts';
import { changedOr, ObjectMap, type Objects } from './object-version.ts';
import type { BoardObject } from './objects.ts';

interface Difference {
  readonly id: Id;
  readonly before: BoardObject | undefined;
  readonly after: BoardObject | undefined;
}

/** What an object counts for, `null` for nothing. */
export type KeyOf = (object: BoardObject) => string | null;

/** Changes on top of a version. They reach nobody before they are finished. */
export class ObjectDraft {
  size: number;
  readonly #before: ObjectMap;
  readonly #changes = new Map<Id, BoardObject | null>();
  readonly #counts = new Map<KeyOf, Map<string, number>>();

  constructor(objects: Objects) {
    this.#before = ObjectMap.of(objects);
    this.size = objects.size;
  }

  get(id: Id): BoardObject | undefined {
    return changedOr(this.#changes, this.#before, id);
  }

  has(id: Id): boolean {
    return this.get(id) !== undefined;
  }

  set(id: Id, object: BoardObject): void {
    if (!this.has(id)) this.size += 1;
    this.#recount(this.get(id), object);
    this.#changes.set(id, object);
  }

  delete(id: Id): void {
    if (this.has(id)) this.size -= 1;
    this.#recount(this.get(id), undefined);
    this.#changes.set(id, null);
  }

  /**
   * How many objects have the key. Only the first question walks through all of them, because a
   * transaction may ask with every operation.
   */
  count(keyOf: KeyOf, key: string): number {
    const known = this.#counts.get(keyOf);
    if (known !== undefined) return known.get(key) ?? 0;
    const counts = new Map<string, number>();
    for (const object of this.values()) add(counts, keyOf(object), 1);
    this.#counts.set(keyOf, counts);
    return counts.get(key) ?? 0;
  }

  #recount(before: BoardObject | undefined, after: BoardObject | undefined): void {
    for (const [keyOf, counts] of this.#counts) {
      if (before !== undefined) add(counts, keyOf(before), -1);
      if (after !== undefined) add(counts, keyOf(after), 1);
    }
  }

  *values(): Generator<BoardObject> {
    const added = new Set(this.#changes.keys());
    for (const [id, object] of this.#before) {
      added.delete(id);
      const current = this.#changes.get(id);
      if (current !== null) yield current ?? object;
    }
    for (const id of added) {
      const object = this.#changes.get(id);
      if (object !== undefined && object !== null) yield object;
    }
  }

  /** Objects that differ from the version before. One that came and went again does not. */
  *differences(): Generator<Difference> {
    for (const [id, object] of this.#changes) {
      const [before, after] = [this.#before.get(id), object ?? undefined];
      if (before !== after) yield { id, before, after };
    }
  }

  finish(): Objects {
    return this.#changes.size === 0 ? this.#before : this.#before.with(this.#changes, this.size);
  }
}

function add(counts: Map<string, number>, key: string | null, by: 1 | -1): void {
  if (key !== null) counts.set(key, (counts.get(key) ?? 0) + by);
}
