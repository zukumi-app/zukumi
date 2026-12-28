import type { Id } from '@zukumi/model';
import { failureCode, requestFile } from '../api/request';
import { whenPersonLeaves } from '../session/tab-memory';
import { KeptPictures } from './kept-pictures';
import { attemptPause, isPassing } from './passing';

export function picturePath(board: Id, media: Id): string {
  return `/api/boards/${board}/media/${media}`;
}

/** All that are open in this tab. They share its connection. */
const sources = new Set<PictureSource>();

/** Loads the pictures of a board for the canvas. Without a connection it waits for a new one. */
export class PictureSource {
  readonly #board: Id;
  readonly #localOf: (media: Id) => Blob | undefined;
  /** Ends what is on its way. Another one follows, unless the board is closed. */
  #asking = new AbortController();
  #isStopped = false;
  /** The person has left. Only a new connection can tell that they are back. */
  #hasLeft = false;
  readonly #waiting = new Set<() => void>();
  readonly #asked = new Map<Id, Promise<Blob>>();
  /** The canvas asks for a picture again whenever it is shown larger. */
  readonly #kept = new KeptPictures();
  readonly #shown: () => ReadonlySet<Id> | null;
  readonly #stopListening: () => void;

  /**
   * Pictures that are still on their way to the server come from this browser. What the board shows is
   * asked for again and again, because a picture can be hidden or deleted. `null` if nobody knows yet.
   */
  constructor(
    board: Id,
    localOf: (media: Id) => Blob | undefined,
    shown: () => ReadonlySet<Id> | null = () => null,
  ) {
    this.#board = board;
    this.#localOf = localOf;
    this.#shown = shown;
    this.#stopListening = whenPersonLeaves(() => {
      this.#hasLeft = true;
      this.#forget();
      this.#asking = new AbortController();
    });
    sources.add(this);
  }

  /** Only fails if there is no such picture for this person. */
  async load(media: Id): Promise<ImageBitmap> {
    const known = this.#localOf(media) ?? this.#kept.get(media);
    return createImageBitmap(known ?? (await this.#requestOnce(media)));
  }

  /** The connection is back, for everything open in this tab. */
  resume(): void {
    for (const source of sources) {
      source.#hasLeft = false;
      source.#goOn();
    }
  }

  /** Objects have gone from the board. */
  tidy(): void {
    const shown = this.#shown();
    if (shown !== null) this.#kept.keepOnly(shown);
  }

  stop(): void {
    this.#isStopped = true;
    this.#stopListening();
    sources.delete(this);
    this.#forget();
    this.#goOn();
  }

  #forget(): void {
    this.#asking.abort();
    this.#asked.clear();
    this.#kept.clear();
  }

  #goOn(): void {
    for (const goOn of this.#waiting) goOn();
  }

  /** The canvas often asks again, for another size, before the first answer is there. */
  #requestOnce(media: Id): Promise<Blob> {
    const asked = this.#asked.get(media);
    if (asked !== undefined) return asked;
    const answer = this.#request(media).finally(() => {
      if (this.#asked.get(media) === answer) this.#asked.delete(media);
    });
    this.#asked.set(media, answer);
    return answer;
  }

  async #request(media: Id): Promise<Blob> {
    for (;;) {
      const { signal } = this.#asking;
      try {
        const picture = await requestFile(picturePath(this.#board, media), signal);
        this.#keep(media, picture, signal);
        return picture;
      } catch (error) {
        // The canvas never asks again for what has failed, so what was forgotten waits instead.
        if (!this.#mayGoOn() || !(signal.aborted || isPassing(failureCode(error)))) throw error;
        await this.#pause();
        if (!this.#mayGoOn()) throw error;
      }
    }
  }

  #keep(media: Id, picture: Blob, signal: AbortSignal): void {
    // The person has left on the way, or the picture may have been hidden.
    if (signal !== this.#asking.signal) signal.throwIfAborted();
    if (!signal.aborted && this.#shown()?.has(media) !== false) this.#kept.put(media, picture);
  }

  #mayGoOn(): boolean {
    return !this.#isStopped;
  }

  #pause(): Promise<void> {
    return new Promise((resolve) => {
      const goOn = (): void => {
        clearTimeout(timer);
        this.#waiting.delete(goOn);
        resolve();
      };
      const timer = setTimeout(() => {
        if (!this.#hasLeft) goOn();
      }, attemptPause);
      this.#waiting.add(goOn);
    });
  }
}
