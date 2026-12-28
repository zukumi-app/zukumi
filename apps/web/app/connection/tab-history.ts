import type { Id } from '@zukumi/model';

/** Undo steps that survive a reload of the page. */
export interface HistoryStore {
  read: () => string | undefined;
  /** Asks for the steps a little later, with the number of operations there is room for. */
  write: (serialize: (most: number) => string) => void;
  /** The same at once, for when what is stored so far must not stay a moment longer. */
  writeNow: (serialize: (most: number) => string) => void;
  /** Stores what still waits. */
  close: () => void;
}

/** Storing takes long after large changes, so whatever happens meanwhile is stored together. */
const pauseMs = 1_000;
/** For undo, and as many for redo. */
const mostOperations = 20_000;

const open = new Set<TabHistory>();

/** Keeps the steps of one person on one board for this tab. */
export class TabHistory implements HistoryStore {
  readonly person: Id;
  readonly #key: string;
  #most = mostOperations;
  #waiting: ((most: number) => string) | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #leave = (): void => {
    if (document.visibilityState === 'hidden') this.#store();
  };

  constructor(person: Id, board: Id) {
    this.person = person;
    this.#key = `zukumi-history/${person}/${board}`;
    document.addEventListener('visibilitychange', this.#leave);
    open.add(this);
  }

  read(): string | undefined {
    return sessionStorage.getItem(this.#key) ?? undefined;
  }

  write(serialize: (most: number) => string): void {
    if (!open.has(this)) return;
    this.#waiting = serialize;
    // Nobody works on a hidden page, and it may end without another sign.
    if (document.visibilityState === 'hidden') this.#store();
    else
      this.#timer ??= setTimeout(() => {
        this.#store();
      }, pauseMs);
  }

  writeNow(serialize: (most: number) => string): void {
    if (!open.has(this)) return;
    this.#waiting = serialize;
    this.#store();
  }

  close(): void {
    this.#store();
    this.#end();
  }

  /** The person has signed out, so nothing of them may arrive in the storage any more. */
  forget(): void {
    this.#waiting = null;
    this.#end();
  }

  #end(): void {
    clearTimeout(this.#timer);
    document.removeEventListener('visibilitychange', this.#leave);
    open.delete(this);
  }

  /** Without room the oldest steps give way. They are only missing after a reload. */
  #store(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const serialize = this.#waiting;
    this.#waiting = null;
    if (serialize === null) return;
    while (!this.#fits(serialize(this.#most)) && this.#most > 0) {
      this.#most = Math.floor(this.#most / 2);
    }
  }

  #fits(history: string): boolean {
    try {
      sessionStorage.setItem(this.#key, history);
      return true;
    } catch {
      // Full, or forbidden by the browser. An outdated history would undo the wrong steps.
      sessionStorage.removeItem(this.#key);
      return false;
    }
  }
}

/** Ends the storing for a person whose data this tab gives up. */
export function forgetHistories(person: Id): void {
  for (const history of open) if (history.person === person) history.forget();
}
