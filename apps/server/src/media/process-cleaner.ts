import { execFile } from 'node:child_process';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { limits } from '@zukumi/model';
import { z } from 'zod';
import { ProblemException } from '../http/problem.ts';
import { describeError } from '../log.ts';
import { type CleaningResult, type ImageCleaner, imageTypes } from './image-cleaner.ts';

// The script lies next to this module, as source and in the build.
const script = fileURLToPath(
  new URL(`./image-process${extname(import.meta.url)}`, import.meta.url),
);
const processesAtOnce = 2;
/** No encoded picture is larger than its pixels, apart from a few bytes. */
const largestAnswer = limits.imageEdge ** 2 * 4 + 1024 * 1024;

const edgeSchema = z.number().int().min(1).max(limits.imageEdge);
const answerSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    type: z.enum(imageTypes),
    width: edgeSchema,
    height: edgeSchema,
  }),
  z.object({ ok: z.literal(false) }),
]);

/**
 * Decodes and encodes every picture anew, each in a process of its own. If a crafted picture breaks
 * the decoder, only that process ends. It gets no environment and no connections, and its memory is
 * free afterwards. It still runs as the same user, so it could read the same files.
 */
export class ProcessCleaner implements ImageCleaner {
  private readonly logger = new Logger(ProcessCleaner.name);
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  private readonly timeLimitMs: number;

  constructor(timeLimitMs = 20_000) {
    this.timeLimitMs = timeLimitMs;
  }

  async clean(bytes: Uint8Array, squareSide?: number): Promise<CleaningResult> {
    // What the browser claims about the type does not count.
    if (!isPicture(bytes)) return { ok: false, code: 'unsupported_media_type' };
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
    if (this.running < processesAtOnce) {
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

function isPicture(bytes: Uint8Array): boolean {
  const start = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  return (
    start.startsWith('\x89PNG\r\n\x1a\n') ||
    start.startsWith('\xff\xd8\xff') ||
    (start.startsWith('RIFF') && start.endsWith('WEBP'))
  );
}

function readAnswer(answer: Buffer): CleaningResult {
  const end = answer.indexOf('\n');
  const result = answerSchema.parse(JSON.parse(answer.toString('utf8', 0, end)));
  if (!result.ok) return { ok: false, code: 'invalid_image' };
  const { type, width, height } = result;
  return { ok: true, image: { type, width, height, bytes: answer.subarray(end + 1) } };
}
