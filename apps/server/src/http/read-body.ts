import type { Readable } from 'node:stream';
import { ProblemException } from './problem.ts';

interface BodyLimits {
  readonly bytes: number;
  /** For the whole body, because a trickle would never be silent long enough. */
  readonly milliseconds: number;
}

/** Reads a body that the framework has left alone, but never more or longer than allowed. */
export async function readBody(
  body: Readable,
  { bytes, milliseconds }: BodyLimits,
): Promise<Buffer> {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    late.reject(new ProblemException('unavailable'));
  }, milliseconds);
  // Destroying the body would close the connection before the answer is out.
  const parts: AsyncIterator<unknown, unknown> = body.iterator({ destroyOnReturn: false });
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await Promise.race([parts.next(), late.promise]);
      if (done === true) return Buffer.concat(chunks);
      if (!Buffer.isBuffer(value)) throw new ProblemException('invalid_request');
      size += value.length;
      if (size > bytes) throw new ProblemException('payload_too_large');
      chunks.push(value);
    }
  } catch (error) {
    // The browser went away in the middle, which is no fault of the server.
    if (body.errored !== null) throw new ProblemException('invalid_request');
    throw error;
  } finally {
    clearTimeout(timer);
    // Lets go of the body, so that somebody else can read the rest. While a part is awaited, that comes
    // first, so nobody waits for this.
    void parts.return?.();
  }
}
