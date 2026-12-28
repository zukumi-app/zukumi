import type { Id } from '@zukumi/model';

const day = 24 * 60 * 60 * 1000;
/** As the data protection concept promises. */
const longestKept = 30 * day;

/**
 * Decides what this browser has kept for too long. What belongs to somebody else goes. The own work of
 * the person who is signed in stays until it is sent or they have decided about it.
 */
export class Expiry {
  /** Where own work has been waiting for too long. */
  readonly ownBoards = new Set<Id>();
  readonly #person: Id;
  readonly #before: number;

  constructor(person: Id, now: number) {
    this.#person = person;
    this.#before = now - longestKept;
  }

  isOwn(person: Id): boolean {
    return person === this.#person;
  }

  /** Nobody could use an entry of others without a readable age. */
  hasToGo(person: Id, board: Id, value: unknown): boolean {
    const since = sinceOf(value);
    const isOld = since !== undefined && since < this.#before;
    if (!this.isOwn(person)) return isOld || since === undefined;
    if (isOld) this.ownBoards.add(board);
    return false;
  }
}

/** Changes, texts and pictures write it down under different names. */
function sinceOf(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const held: { createdAt?: unknown; at?: unknown; addedAt?: unknown } = value;
  const { createdAt, at, addedAt } = held;
  return [createdAt, at, addedAt].find((time) => typeof time === 'number');
}
