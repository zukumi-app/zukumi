import type { Id } from './base.ts';
import type { BoardObject } from './objects.ts';

export type Objects = ReadonlyMap<Id, BoardObject>;
/** Differences to another version, `null` for an object that is gone. */
export type Changes = ReadonlyMap<Id, BoardObject | null>;

/**
 * One version of the objects of a board. It never changes from outside. The next version shares all
 * objects that stay the same, so the cost of a change depends on its size and not on the board.
 */
export class ObjectMap implements Objects {
  readonly size: number;
  #base: Objects;
  #changes: Changes;

  constructor(base: Objects, changes: Changes, size: number) {
    this.#base = base;
    this.#changes = changes;
    this.size = size;
  }

  static of(objects: Objects): ObjectMap {
    return objects instanceof ObjectMap ? objects : new ObjectMap(objects, new Map(), objects.size);
  }

  with(changes: Changes, size: number): ObjectMap {
    const next = new ObjectMap(this.#base, new Map([...this.#changes, ...changes]), size);
    // Every version copies the differences. A full copy now and then keeps both kinds of work small.
    if (next.#changes.size ** 2 > 2 * this.#base.size) next.#merge();
    return next;
  }

  get(id: Id): BoardObject | undefined {
    return changedOr(this.#changes, this.#base, id);
  }

  has(id: Id): boolean {
    return this.get(id) !== undefined;
  }

  entries(): MapIterator<[Id, BoardObject]> {
    return this.#merge().entries();
  }

  keys(): MapIterator<Id> {
    return this.#merge().keys();
  }

  values(): MapIterator<BoardObject> {
    return this.#merge().values();
  }

  [Symbol.iterator](): MapIterator<[Id, BoardObject]> {
    return this.entries();
  }

  forEach(visit: (object: BoardObject, id: Id, objects: Objects) => void): void {
    this.#merge().forEach((object, id) => {
      visit(object, id, this);
    });
  }

  /** Whoever walks through all objects pays for them anyway. */
  #merge(): Objects {
    if (this.#changes.size === 0) return this.#base;
    const merged = new Map(this.#base);
    for (const [id, object] of this.#changes) {
      if (object === null) merged.delete(id);
      else merged.set(id, object);
    }
    this.#base = merged;
    this.#changes = new Map();
    return merged;
  }
}

export function changedOr(changes: Changes, base: Objects, id: Id): BoardObject | undefined {
  const changed = changes.get(id);
  return changed === undefined ? base.get(id) : (changed ?? undefined);
}
