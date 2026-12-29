import { execFile } from 'node:child_process';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { limits } from '@zukumi/model';
import { ProblemException } from '../http/problem.ts';
import { describeError } from '../log.ts';
import type { CleaningResult, ImageCleaner } from './image-cleaner.ts';
import { largestAnswer, readAnswer, typeOf } from './picture-answer.ts';

// The script lies next to this module, as source and in the build.
const script = fileURLToPath(
  new URL(`./image-process${extname(import.meta.url)}`, import.meta.url),
);

/**
 * Decodes and encodes every picture anew, each in a process of its own. If a crafted picture breaks
 * the decoder, only that process ends. It gets no environment and no connections, and its memory is
 * free afterwards. It still runs as the same user and could read the same files, so the stack puts it
 * into a container of its own.
 */
export class ProcessCleaner implements ImageCleaner {
  private readonly logger = new Logger(ProcessCleaner.name);
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  private readonly timeLimitMs: number;
  private readonly processesAtOnce: number;

  constructor(timeLimitMs = 20_000, processesAtOnce = 2) {
    this.timeLimitMs = timeLimitMs;
    this.processesAtOnce = processesAtOnce;
  }

  async clean(bytes: Uint8Array, squareSide?: number): Promise<CleaningResult> {
    if (typeOf(bytes) === null) return { ok: false, code: 'unsupported_media_type' };
    await this.enter();
    try {
      return readAnswer(await this.process(bytes, squareSide));
    } catch (error) {
      this.logger.error('picture not processed', describeError(error));
      throw new ProblemException('unavailable');
    } finally {
      this.leave();
    }
  }

  private process(bytes: Uint8Array, squareSide?: number): Promise<Buffer> {
    const sizes = [limits.imageEdge, ...(squareSide === undefined ? [] : [squareSide])];
    return new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [script, ...sizes.map(String)],
        {
          encoding: 'buffer',
          cwd: '/',
          env: {},
          killSignal: 'SIGKILL',
          maxBuffer: largestAnswer,
          timeout: this.timeLimitMs,
        },
        (error, answer) => {
          if (error === null) resolve(answer);
          else reject(new Error('The process for a picture failed', { cause: error }));
        },
      );
      // If the process ends before it has read everything, its end is what counts.
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(bytes);
    });
  }

  private async enter(): Promise<void> {
    if (this.running < this.processesAtOnce) {
      this.running += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiting.push(resolve);
    });
  }

  /** Hands the place over to the next one, if there is one. */
  private leave(): void {
    const next = this.waiting.shift();
    if (next === undefined) this.running -= 1;
    else next();
  }
}
