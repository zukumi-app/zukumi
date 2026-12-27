import * as Y from 'yjs';
import { limits } from '../limits.ts';

/**
 * Work Yjs may do for one transaction, in look-ups of single items. A crafted update can make it
 * compare every item with every other one, which would block the server for seconds.
 */
export class Effort {
  #spent = 0;

  get isExceeded(): boolean {
    return this.#spent > limits.textSteps;
  }

  /** Throws when the limit is reached. Nothing else can stop Yjs in the middle of its work. */
  spend(steps: number): void {
    this.#spent += steps;
    if (this.isExceeded) throw new Error('The texts need too much work');
  }
}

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

interface Sibling {
  readonly chain: { size: number };
  /** Another sibling was put directly in front of this one. */
  isPreceded: boolean;
}

/**
 * Items with the same left neighbour. Yjs compares them without looking them up, so they have to be
 * paid for in advance. Whoever writes in front of the last own item again and again builds a chain,
 * inside which nothing has to be compared. Between two chains every pair may be.
 */
export class Siblings {
  readonly #groups = new Map<string, Map<string, Sibling>>();
  readonly #effort: Effort;
  #pairs = 0;

  constructor(effort: Effort) {
    this.#effort = effort;
  }

  addAll(doc: Y.Doc): void {
    for (const type of doc.share.values()) this.#addContentOf(type);
  }

  /** Has to be called before the update is applied. Its items belong to one session. */
  addNew(items: readonly Y.Item[], doc: Y.Doc): void {
    const places = new Map<Y.Item, string>();
    const placeAt = (id: Y.ID): string => {
      const own = itemAt(items, id);
      if (own !== undefined) return places.get(own) ?? '';
      const known = itemAt(doc.store.clients.get(id.client) ?? [], id);
      return known instanceof Y.Item ? placeOf(known.parent) : '';
    };
    for (const item of items) {
      const neighbour = item.origin ?? item.rightOrigin;
      const place = neighbour === null ? placeOf(item.parent) : placeAt(neighbour);
      places.set(item, place);
      this.#add(item, place);
    }
  }

  /** Pays once more for all of them, because the text is about to be opened again. */
  payAgain(): void {
    this.#effort.spend(this.#pairs);
  }

  /** From the end to the start, so that the right neighbour of an item always comes first. */
  #addContentOf(type: Pick<Y.XmlFragment, '_start' | '_item' | '_map'>): void {
    // Every value an attribute ever had stays in a chain. A new one without neighbour passes them all.
    for (const latest of type._map.values()) {
      for (let item: Y.Item | null = latest; item !== null; item = item.left) {
        this.#add(item, placeIn(type._item));
      }
    }
    const items: Y.Item[] = [];
    for (let item = type._start; item !== null; item = item.right) items.push(item);
    for (const item of items.reverse()) {
      this.#add(item, placeIn(type._item));
      if (item.content instanceof Y.ContentType) this.#addContentOf(item.content.type);
    }
  }

  #add({ id, origin, rightOrigin }: Y.Item, place: string): void {
    const group = origin === null ? place : keyOf(origin);
    const siblings = this.#groups.get(group) ?? new Map<string, Sibling>();
    this.#groups.set(group, siblings);
    const next = rightOrigin === null ? undefined : siblings.get(keyOf(rightOrigin));
    const chain = next === undefined || next.isPreceded ? { size: 0 } : next.chain;
    if (next !== undefined) next.isPreceded = true;
    const others = siblings.size - chain.size;
    chain.size += 1;
    siblings.set(keyOf(id), { chain, isPreceded: false });
    this.#pairs += others;
    this.#effort.spend(others);
  }
}

function keyOf({ client, clock }: Y.ID): string {
  return `${String(client)}/${String(clock)}`;
}

/** Items without a left neighbour are siblings if they are in the same place. */
function placeOf(parent: Y.Item['parent']): string {
  if (parent instanceof Y.ID) return `in ${keyOf(parent)}`;
  return placeIn(parent instanceof Y.AbstractType ? parent._item : null);
}

function placeIn(container: Y.Item | null): string {
  return container === null ? 'top' : `in ${keyOf(container.id)}`;
}

/** Finds the item that contains the id. The items are sorted and leave no gap. */
function itemAt<T extends Y.Item | Y.GC>(
  items: readonly T[],
  { client, clock }: Y.ID,
): T | undefined {
  let low = 0;
  let high = items.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const item = items[middle];
    if (item?.id.client !== client) return undefined;
    if (clock < item.id.clock) high = middle - 1;
    else if (clock >= item.id.clock + item.length) low = middle + 1;
    else return item;
  }
  return undefined;
}
