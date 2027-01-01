import { whenPersonLeaves } from '../session/tab-memory';
import type { BoardQueuePorts } from './board-queue';
import type { WaitingPicture } from './waiting-picture';

type LatePorts = Pick<BoardQueuePorts, 'board' | 'person' | 'loadQueue' | 'storageFailed'>;

/** Keeps pictures for the next visit that were not ready before the board was closed. */
export class LatePictures {
  readonly #ports: LatePorts;
  readonly #closed = Promise.withResolvers<'closed'>();
  #hasLeft = false;

  constructor(ports: LatePorts) {
    this.#ports = ports;
  }

  /** The board is closed. Takes what is still being added. */
  expect(adding: Promise<void>): void {
    this.#closed.resolve('closed');
    // Nothing may be left of somebody who has signed out.
    const stopListening = whenPersonLeaves(() => {
      this.#hasLeft = true;
    });
    void adding.then(stopListening);
  }

  /** Closing the board can leave the queue without an answer, so nobody waits for it any longer then. */
  async keepUnless(added: Promise<void>, picture: WaitingPicture): Promise<void> {
    const outcome = await Promise.race([this.#closed.promise, added]);
    if (outcome === 'closed') await this.#keep(picture);
  }

  async #keep(picture: WaitingPicture): Promise<void> {
    const { board, person, loadQueue, storageFailed } = this.#ports;
    try {
      const { openBrowserPictures } = await loadQueue();
      const storage = await openBrowserPictures(person, board);
      try {
        if (!this.#hasLeft) await storage.save(picture);
      } finally {
        storage.close();
      }
    } catch {
      storageFailed();
    }
  }
}
