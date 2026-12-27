import type { Readable } from 'node:stream';

interface RestLimits {
  readonly bytes: number;
  readonly milliseconds: number;
}

/**
 * Reads and forgets what is left of a body, but never more or longer than allowed. Says whether the end
 * was reached. A rest that stays would hold up the next request on the connection, and closing the
 * connection on it could take the answer along.
 */
export function discardRest(body: Readable, { bytes, milliseconds }: RestLimits): Promise<boolean> {
  if (body.readableEnded || body.destroyed) return Promise.resolve(body.readableEnded);
  return new Promise((resolve) => {
    let left = bytes;
    const finish = (isOver: boolean): void => {
      clearTimeout(timer);
      // Whatever still comes runs into the void until the connection closes.
      body.off('data', count).off('end', end).off('close', giveUp);
      resolve(isOver);
    };
    const count = (chunk: Buffer): void => {
      left -= chunk.length;
      if (left < 0) giveUp();
    };
    const end = (): void => {
      finish(true);
    };
    const giveUp = (): void => {
      finish(false);
    };
    const timer = setTimeout(giveUp, milliseconds);
    body.on('data', count).on('end', end).on('close', giveUp).resume();
  });
}
