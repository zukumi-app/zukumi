import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ImageCleaner } from '../src/media/image-cleaner.ts';
import { createPictureService } from '../src/media/picture-service.ts';
import { ProcessCleaner } from '../src/media/process-cleaner.ts';
import { SocketCleaner } from '../src/media/socket-cleaner.ts';
import { pictures } from './support/pictures.ts';

Logger.overrideLogger(false);
const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
let directory: string;
let socket: string;
let service: Server;

beforeEach(async () => {
  // Paths of sockets must be short.
  directory = await mkdtemp(join(tmpdir(), 'zp-'));
  socket = join(directory, 's');
});

afterEach(async () => {
  service.close();
  await rm(directory, { recursive: true });
});

async function start(server: Server): Promise<void> {
  service = server;
  await once(service.listen(socket), 'listening');
}

const startWith = (cleaner: ImageCleaner) => start(createPictureService(cleaner, logger));

it('OBJ-07 AK4: with a picture should answer the same as without a container', async () => {
  await startWith(new ProcessCleaner());

  const result = await new SocketCleaner(socket).clean(pictures.png);

  expect(result).toEqual(await new ProcessCleaner().clean(pictures.png));
  expect(result).toMatchObject({ ok: true, image: { width: 24, height: 16 } });
});

it('with a side given should answer with a square of this size', async () => {
  await startWith(new ProcessCleaner());

  const result = await new SocketCleaner(socket).clean(pictures.png, 8);

  expect(result).toMatchObject({ ok: true, image: { width: 8, height: 8 } });
});

it('B9: with a damaged picture should pass the refusal on', async () => {
  await startWith(new ProcessCleaner());

  const result = await new SocketCleaner(socket).clean(pictures.png.subarray(0, 300));

  expect(result).toEqual({ ok: false, code: 'invalid_image' });
});

it('B9: with something else than a picture should not even send it', async () => {
  const cleaner = { clean: vi.fn() };
  await startWith(cleaner);

  const result = await new SocketCleaner(socket).clean(Buffer.from('<!doctype html>'));

  expect(result).toEqual({ ok: false, code: 'unsupported_media_type' });
  expect(cleaner.clean).not.toHaveBeenCalled();
});

it('B9: with a service that fails should ask to try again and log no content', async () => {
  await startWith({ clean: () => Promise.reject(new Error('Words of somebody')) });

  const attempt = new SocketCleaner(socket).clean(pictures.png);

  await expect(attempt).rejects.toMatchObject({ code: 'unavailable' });
  expect(JSON.stringify(logger.error.mock.calls)).not.toContain('Words of somebody');
});

it('B9: with a service that answers with a page should not store it', async () => {
  await start(
    createServer((_request, response) => {
      response.end('<!doctype html>');
    }),
  );

  const attempt = new SocketCleaner(socket).clean(pictures.png);

  await expect(attempt).rejects.toMatchObject({ code: 'unavailable' });
});

it('B9: with a service that never answers should give up', async () => {
  await startWith({ clean: () => Promise.withResolvers<never>().promise });

  const attempt = new SocketCleaner(socket, 50).clean(pictures.png);

  await expect(attempt).rejects.toMatchObject({ code: 'unavailable' });
});

it('with no service there should ask to try again', async () => {
  service = createServer();

  const attempt = new SocketCleaner(socket).clean(pictures.png);

  await expect(attempt).rejects.toMatchObject({ code: 'unavailable' });
});

it('with a look at its health should answer', async () => {
  await startWith(new ProcessCleaner());

  const status = await new Promise((resolve) => {
    const asking = request({ socketPath: socket }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    asking.end();
  });

  expect(status).toBe(200);
});
