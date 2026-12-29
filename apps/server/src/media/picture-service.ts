import { createServer, type Server } from 'node:http';
import type { LoggerService } from '@nestjs/common';
import { limits } from '@zukumi/model';
import { z } from 'zod';
import { readBody } from '../http/read-body.ts';
import { describeError } from '../log.ts';
import type { ImageCleaner } from './image-cleaner.ts';
import { writeAnswer } from './picture-answer.ts';

/** The servers have the whole picture before they send it. */
const longestReadMs = 10_000;
/** Present if the picture has to become a square. */
export const sideHeader = 'x-square-side';
const sideSchema = z.coerce.number().int().min(1).max(limits.imageEdge).optional();

/** Encodes pictures for the servers. Knows neither who sends a picture nor where it belongs. */
export function createPictureService(cleaner: ImageCleaner, logger: LoggerService): Server {
  return createServer((request, response) => {
    if (request.method === 'GET') {
      response.end();
      return;
    }
    const answer = async (): Promise<Buffer> => {
      const body = { bytes: limits.imageBytes, milliseconds: longestReadMs };
      const side = sideSchema.parse(request.headers[sideHeader]);
      return writeAnswer(await cleaner.clean(await readBody(request, body), side));
    };
    answer().then(
      (bytes) => response.end(bytes),
      (error: unknown) => {
        logger.error('picture not encoded', describeError(error));
        response.writeHead(503, { connection: 'close' }).end();
      },
    );
  });
}
