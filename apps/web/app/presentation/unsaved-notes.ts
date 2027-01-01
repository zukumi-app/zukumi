import type { Id } from '@zukumi/model';
import { shallowReactive } from 'vue';
import { failureCode } from '../api/request';
import { rememberPerson } from '../session/same-person';
import { currentMe } from '../session/session';
import type { Slide } from './slides';

export interface SavingPorts {
  save: (frame: Id, text: string) => Promise<void>;
  /** Called for the first of several failures in a row. */
  failed: (error: unknown) => void;
}

export interface UnsavedNotes {
  /** Whether the server lacks something it could take. */
  isWaiting: () => boolean;
  isEmpty: () => boolean;
  get: (place: Id) => string | null;
  /** Those for slides that are gone, to copy from. */
  leftOver: (slides: readonly Slide[]) => string[];
  keep: (place: Id, text: string) => void;
  saveNow: () => Promise<void>;
}

interface Written {
  readonly text: string;
  /** The server knows no such slide, or not yet, or the person may no longer write. */
  readonly isRefused: boolean;
}

const pauseMs = 800;
export const retryMs = 5_000;

const byPersonAndBoard = shallowReactive(new Map<string, UnsavedNotes>());

function keyOf(board: Id): string {
  return `${currentMe.value?.person.id ?? ''} ${board}`;
}

/** The same for everybody who asks, so that a panel opened again goes on with what is not saved yet. */
export function unsavedNotes(board: Id, ports: SavingPorts): UnsavedNotes {
  const key = keyOf(board);
  const known = byPersonAndBoard.get(key);
  if (known !== undefined) return known;
  const created = keepUnsaved(ports);
  byPersonAndBoard.set(key, created);
  return created;
}

export function hasUnsavedNotes(board: Id): boolean {
  return byPersonAndBoard.get(keyOf(board))?.isWaiting() ?? false;
}

/** Whether a reload would lose something, also what the server cannot take. */
export function wouldLoseNotes(board: Id): boolean {
  return byPersonAndBoard.get(keyOf(board))?.isEmpty() === false;
}

/** Tells the first of several failures in a row. */
export function tellOnce(failed: (error: unknown) => void): {
  tell: (error: unknown) => void;
  worked: () => void;
} {
  const isSamePerson = rememberPerson();
  let hasFailed = false;
  return {
    tell: (error) => {
      // A frame may not be saved yet, or be deleted and come back. The next attempt comes by itself.
      if (failureCode(error) === 'not_found') return;
      if (!hasFailed && isSamePerson()) failed(error);
      hasFailed = true;
    },
    worked: () => {
      hasFailed = false;
    },
  };
}

function isRefusal(error: unknown): boolean {
  return ['not_found', 'forbidden'].includes(failureCode(error));
}

function markRefused(notes: Map<Id, Written>, place: Id, written: Written): void {
  if (notes.get(place) === written) notes.set(place, { ...written, isRefused: true });
}

/** Keeps what has been written until it is saved: after a pause, or when the page is hidden. */
function keepUnsaved({ save, failed }: SavingPorts): UnsavedNotes {
  const unsaved = shallowReactive(new Map<Id, Written>());
  const isSamePerson = rememberPerson();
  const failures = tellOnce(failed);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function saveIn(milliseconds: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => void saveNow(), milliseconds);
  }

  async function saveNow(): Promise<void> {
    clearTimeout(timer);
    await turns.take();
  }

  async function send(place: Id, written: Written): Promise<void> {
    // The server would give the notes to whoever is signed in by then.
    if (!isSamePerson()) return;
    try {
      await save(place, written.text);
      failures.worked();
    } catch (error) {
      failures.tell(error);
      if (isRefusal(error)) markRefused(unsaved, place, written);
      throw error;
    }
  }

  /** All at once, because a page that closes sends nothing any more after the first answer. */
  async function saveWaiting(): Promise<void> {
    const results = await Promise.allSettled(
      [...unsaved].map(async ([place, written]) => {
        await send(place, written);
        if (unsaved.get(place) === written) unsaved.delete(place);
      }),
    );
    if (results.some(({ status }) => status === 'rejected')) saveIn(retryMs);
  }

  const turns = takeTurns(saveWaiting);

  whenHidden(() => {
    // A page that closes cannot wait for its turn. If it stays, the next save settles the order.
    turns.squeezeIn(() => [...unsaved].map((each) => send(...each).catch(() => undefined)));
    void saveNow();
  });
  return {
    isWaiting: () => [...unsaved.values()].some(({ isRefused }) => !isRefused),
    isEmpty: () => unsaved.size === 0,
    get: (place) => unsaved.get(place)?.text ?? null,
    leftOver: (slides) => withoutSlide(unsaved, slides),
    keep: (place, text) => {
      unsaved.set(place, { text, isRefused: false });
      saveIn(pauseMs);
    },
    saveNow,
  };
}

function withoutSlide(notes: ReadonlyMap<Id, Written>, slides: readonly Slide[]): string[] {
  return [...notes]
    .filter(([place, { text }]) => text.trim() !== '' && !slides.some(({ id }) => id === place))
    .map(([, { text }]) => text);
}

/** Whoever closes or reloads the page also hides it. */
function whenHidden(act: () => void): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') act();
  });
}

/** Does the same thing one after the other, because the server keeps whatever arrives last. */
function takeTurns(work: () => Promise<void>): {
  take: () => Promise<void>;
  /** Does something at once if a turn is running. The next turn waits for both. */
  squeezeIn: (start: () => Promise<void>[]) => void;
} {
  let running: Promise<unknown> | null = null;
  return {
    take: async () => {
      const own = running === null ? work() : running.then(work);
      running = own;
      await own;
      if (running === own) running = null;
    },
    squeezeIn: (start) => {
      if (running !== null) running = Promise.all([running, ...start()]);
    },
  };
}
