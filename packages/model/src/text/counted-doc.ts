import * as Y from 'yjs';
import type { Effort } from './effort.ts';

class CountedItems extends Map<number, (Y.Item | Y.GC)[]> {
  readonly #effort: Effort;

  constructor(effort: Effort) {
    super();
    this.#effort = effort;
  }

  override get(session: number): (Y.Item | Y.GC)[] | undefined {
    this.#effort.spend(1);
    return super.get(session);
  }
}

/** Document that pays for every item Yjs looks up in it. */
export function countedDoc(effort: Effort): Y.Doc {
  const doc = new Y.Doc();
  doc.store.clients = new CountedItems(effort);
  return doc;
}
