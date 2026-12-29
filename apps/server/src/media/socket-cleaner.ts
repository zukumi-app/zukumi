import { request } from 'node:http';
import type { Readable } from 'node:stream';
import { Logger } from '@nestjs/common';
import { ProblemException } from '../http/problem.ts';
import { readBody } from '../http/read-body.ts';
import { describeError } from '../log.ts';
import type { CleaningResult, ImageCleaner } from './image-cleaner.ts';
import { largestAnswer, readAnswer, typeOf } from './picture-answer.ts';
import { sideHeader } from './picture-service.ts';

/** Has pictures encoded in a container without a network, which only a socket in a volume leads to. */
export class SocketCleaner implements ImageCleaner {
  private readonly logger = new Logger(SocketCleaner.name);

  private readonly socketPath: string;
  private readonly timeLimitMs: number;

  /** Long enough for all pictures that can wait there at once. */
  constructor(socketPath: string, timeLimitMs = 120_000) {
    this.socketPath = socketPath;
    this.timeLimitMs = timeLimitMs;
  }

  async clean(bytes: Uint8Array, squareSide?: number): Promise<CleaningResult> {
    if (typeOf(bytes) === null) return { ok: false, code: 'unsupported_media_type' };
    try {
      return readAnswer(await this.send(bytes, squareSide));
    } catch (error) {
      this.logger.error('picture not processed', describeError(error));
      throw new ProblemException('unavailable');
    }
  }

  private async send(bytes: Uint8Array, squareSide?: number): Promise<Buffer> {
    const answer = await new Promise<Readable>((resolve, reject) => {
      const sending = request(
        {
          socketPath: this.socketPath,
          method: 'POST',
          headers: {
            'content-length': bytes.length,
            ...(squareSide !== undefined && { [sideHeader]: squareSide }),
          },
          signal: AbortSignal.timeout(this.timeLimitMs),
        },
        (response) => {
          if (response.statusCode === 200) resolve(response);
          else reject(new Error('The picture service has refused'));
        },
      );
      sending.on('error', reject);
      sending.end(bytes);
    });
    return readBody(answer, { bytes: largestAnswer, milliseconds: this.timeLimitMs });
  }
}
