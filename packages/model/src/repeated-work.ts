import { isRecord, type Id } from './base.ts';
import { isCellLooks } from './kinds/table-looks.ts';
import { limits } from './limits.ts';
import { valueOf, type BoardObject } from './objects.ts';

/** Merging and checking the look of one cell takes about as long as going through so many names. */
const namesPerLook = 20;

/**
 * Work for objects that a transaction changes more than once. Every change goes through the whole
 * object, so many of them on a large one would block the server. The first change of each object is
 * free, because the size of the board limits all of them together.
 */
export class RepeatedWork {
  #names = 0;
  #bytes = 0;
  readonly #changed = new Set<Id>();
  readonly #saved = new Set<Id>();

  get isExceeded(): boolean {
    return this.#names > limits.repeatedNames || this.#bytes > limits.repeatedBytes;
  }

  /** An operation is about to go through the object. */
  change(object: BoardObject): void {
    if (this.#changed.has(object.id)) this.#names += namesIn(object);
    this.#changed.add(object.id);
  }

  /** The looks of whole rows are about to be merged with a change, however small that is. */
  merge(object: BoardObject, basis: Readonly<Record<string, unknown>> = {}): void {
    for (const name of Object.keys(basis).filter(isCellLooks)) {
      const looks = valueOf(object, name);
      if (isRecord(looks)) this.#names += Object.keys(looks).length * namesPerLook;
    }
  }

  /** The object has become part of the entry as a whole. */
  save(object: BoardObject): void {
    if (this.#saved.has(object.id)) this.#bytes += JSON.stringify(object).length;
    this.#saved.add(object.id);
  }
}

function namesIn({ props, texts, changedSeqs }: BoardObject): number {
  return [props, texts, changedSeqs].reduce((sum, names) => sum + Object.keys(names).length, 0);
}
