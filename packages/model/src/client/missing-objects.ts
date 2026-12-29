import type { Id } from '../base.ts';
import { objectIdOf, type EntryOperation } from '../operations.ts';

/** Objects the board has but this browser cannot read. Changes of them mean nothing here. */
export class MissingObjects {
  readonly #ids = new Set<Id>();

  get size(): number {
    return this.#ids.size;
  }

  startWith(ids: readonly Id[]): void {
    this.#ids.clear();
    for (const id of ids) this.#ids.add(id);
  }

  add(id: Id): void {
    this.#ids.add(id);
  }

  /** All of it has come, or it is deleted. */
  forget(id: Id): void {
    this.#ids.delete(id);
  }

  /** What is left of an entry. An object is no longer missing once it comes as a whole. */
  without(operations: EntryOperation[]): EntryOperation[] {
    if (this.#ids.size === 0) return operations;
    return operations.filter((operation) => {
      const id = objectIdOf(operation);
      const { op } = operation;
      if (op === 'create' || op === 'replace' || op === 'delete') this.#ids.delete(id);
      return !this.#ids.has(id);
    });
  }
}
