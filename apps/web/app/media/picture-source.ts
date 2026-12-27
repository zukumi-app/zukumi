import type { Id } from '@zukumi/model';
import { failureCode, requestFile } from '../api/request';
import { attemptPause, isPassing } from './passing';

export function picturePath(board: Id, media: Id): string {
  return `/api/boards/${board}/media/${media}`;
}

/** Loads the pictures of a board for the canvas. Without a connection it waits for a new one. */
export class PictureSource {
  readonly #board: Id;
  readonly #localOf: (media: Id) => Blob | undefined;
  readonly #stopping = new AbortController();
  readonly #waiting = new Set<() => void>();

  /** Pictures that are still on their way to the server come from this browser. */
  constructor(board: Id, localOf: (media: Id) => Blob | undefined) {
    this.#board = board;
    this.#localOf = localOf;
  }

  /** Only fails if there is no such picture for this person. */
  async load(media: Id): Promise<ImageBitmap> {
    return createImageBitmap(this.#localOf(media) ?? (await this.#request(media)));
  }

  /** The connection is back. */
  resume(): void {
    for (const goOn of this.#waiting) goOn();
  }

  stop(): void {
    this.#stopping.abort();
    this.resume();
  }

  async #request(media: Id): Promise<Blob> {
    const { signal } = this.#stopping;
    for (;;) {
      try {
        return await requestFile(picturePath(this.#board, media), signal);
      } catch (error) {
        if (signal.aborted || !isPassing(failureCode(error))) throw error;
        await this.#pause();
      }
    }
  }

  #pause(): Promise<void> {
    return new Promise((resolve) => {
      const goOn = (): void => {
        clearTimeout(timer);
        this.#waiting.delete(goOn);
        resolve();
      };
      const timer = setTimeout(goOn, attemptPause);
      this.#waiting.add(goOn);
    });
  }
}
