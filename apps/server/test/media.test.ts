import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, rm } from 'node:fs/promises';
import { type ClientRequest, type IncomingMessage, request as openRequest } from 'node:http';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { StorageUsage } from '../src/media/storage-usage.ts';
import type { ImageCleaner } from '../src/media/image-cleaner.ts';
import { IMAGE_CLEANER } from '../src/tokens.ts';
import type { Client } from './support/client.ts';
import { pictures, pngChunk, withPngChunks } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const mebibyte = 1024 * 1024;

let server: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
  jonas = await server.signIn('jonas');
});

afterAll(async () => {
  await server.close();
});

const other = accountOf('jonas');

function pathOf(board: Id, id: string): string {
  return `/api/boards/${board}/media/${id}`;
}

function rowsOf(board: Id) {
  return server.database.selectFrom('media').selectAll().where('board_id', '=', board).execute();
}

async function upload(
  client: Client,
  board: Id,
  picture: Buffer,
  { id = randomUUID(), type = 'image/png' } = {},
) {
  const response = await fetch(server.url + pathOf(board, id), {
    method: 'PUT',
    headers: { cookie: client.cookie, origin: server.url, 'content-type': type },
    body: new Uint8Array(picture),
  });
  return { id, status: response.status, body: await response.json() };
}

function answerTo(sending: ClientRequest): Promise<IncomingMessage> {
  return new Promise((resolve) => {
    sending.once('response', resolve);
  });
}

/** An upload under control of the test: it stays open until the test ends it. */
function openUpload(client: Client, board: Id): ClientRequest {
  const sending = openRequest(server.url + pathOf(board, randomUUID()), {
    method: 'PUT',
    headers: { cookie: client.cookie, origin: server.url, 'content-type': 'image/png' },
  });
  // Breaking off is part of the tests and reports itself as an error.
  sending.on('error', () => undefined);
  return sending;
}

async function show(client: Client, board: Id, id: string, headers: Record<string, string> = {}) {
  const response = await fetch(server.url + pathOf(board, id), {
    headers: { cookie: client.cookie, ...headers },
  });
  return { response, bytes: Buffer.from(await response.arrayBuffer()) };
}

it('OBJ-07 AK4: with a picture that says where it was taken should store it without', async () => {
  const board = await aylin.createBoard();
  const place = Buffer.from('51.3397 N 12.3731 E');

  const { id, status, body } = await upload(aylin, board, withPngChunks(pngChunk('eXIf', place)));

  const { bytes } = await show(aylin, board, id);
  expect([status, body]).toEqual([201, { id, width: 24, height: 16 }]);
  expect(bytes.includes(place)).toBe(false);
  expect(await sharp(bytes).raw().toBuffer()).toEqual(await sharp(pictures.png).raw().toBuffer());
});

it('with a wrong claim about the type should go by the content', async () => {
  const board = await aylin.createBoard();

  const { id } = await upload(aylin, board, pictures.webp, { type: 'image/png' });

  const { response } = await show(aylin, board, id);
  expect(response.headers.get('content-type')).toBe('image/webp');
});

it('with a repeated upload should answer the same and store it once', async () => {
  const board = await aylin.createBoard();
  const first = await upload(aylin, board, pictures.jpeg);

  const repeated = await Promise.all(
    [1, 2].map(() => upload(aylin, board, pictures.jpeg, { id: first.id })),
  );

  expect(repeated).toEqual([first, first]);
  expect(await rowsOf(board)).toHaveLength(1);
});

it('with the same picture under two ids should keep one file for the board', async () => {
  const board = await aylin.createBoard();
  await upload(aylin, board, pictures.webp);

  await upload(aylin, board, pictures.webp);

  expect(await rowsOf(board)).toHaveLength(2);
  expect(await readdir(join(server.mediaDirectory, board))).toHaveLength(1);
});

it('with an id that belongs to another picture should refuse it and keep the first', async () => {
  const board = await aylin.createBoard();
  const { id } = await upload(aylin, board, pictures.png);

  const second = await upload(aylin, board, pictures.jpeg, { id });

  expect(second).toMatchObject({ status: 409, body: { code: 'id_taken' } });
  expect((await show(aylin, board, id)).response.headers.get('content-type')).toBe('image/png');
});

it('B16: with a picture of another board should not find it, although both are visible', async () => {
  const [board, elsewhere] = [await aylin.createBoard(), await aylin.createBoard()];
  const { id } = await upload(aylin, board, pictures.png);

  const { response } = await show(aylin, elsewhere, id);

  expect(response.status).toBe(404);
});

it.each(['view', 'comment'] as const)(
  'ZUG-11 AK1: with the right "%s" should show pictures but not take any',
  async (right) => {
    const board = await aylin.createBoard();
    const { id } = await upload(aylin, board, pictures.png);
    await aylin.share(board, other, right);

    const refused = await upload(jonas, board, pictures.png);

    expect(refused).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect((await show(jonas, board, id)).response.status).toBe(200);
    expect(await rowsOf(board)).toHaveLength(1);
  },
);

it.each(['edit', 'full'] as const)(
  'ZUG-11 AK1: with the right "%s" should take pictures',
  async (right) => {
    const board = await aylin.createBoard();
    await aylin.share(board, other, right);

    const { status } = await upload(jonas, board, pictures.png);

    expect(status).toBe(201);
  },
);

it('ZUG-10 AK2: with no access should answer as if there was no board', async () => {
  const board = await aylin.createBoard();
  const { id } = await upload(aylin, board, pictures.png);

  const answers = [
    (await show(jonas, board, id)).response.status,
    (await upload(jonas, board, pictures.png)).status,
    (await upload(jonas, randomUUID(), pictures.png)).status,
  ];

  expect(answers).toEqual([404, 404, 404]);
});

it('B8: with no access should answer before the picture has arrived', async () => {
  const board = await aylin.createBoard();
  const sending = openUpload(jonas, board);
  sending.write(pictures.png.subarray(0, 100));

  const answer = await answerTo(sending);

  expect(answer.statusCode).toBe(404);
  sending.destroy();
});

it('B8: with a picture that is too large should refuse it and store nothing', async () => {
  const board = await aylin.createBoard();
  const picture = Buffer.concat([pictures.png, Buffer.alloc(15 * mebibyte)]);

  const refused = await upload(aylin, board, picture);

  expect(refused).toMatchObject({ status: 413, body: { code: 'payload_too_large' } });
  expect(await rowsOf(board)).toEqual([]);
});

it('B8: with a picture that never ends should refuse it at the limit', async () => {
  const board = await aylin.createBoard();
  const sending = openUpload(aylin, board);
  sending.write(Buffer.alloc(15 * mebibyte + 1));

  const answer = await answerTo(sending);

  expect(answer.statusCode).toBe(413);
  sending.destroy();
});

it('with an upload that breaks off should store nothing and take the next one', async () => {
  const board = await aylin.createBoard();
  const sending = openUpload(aylin, board);
  sending.write(pictures.png.subarray(0, 100));
  await once(sending, 'socket');
  sending.destroy();
  await new Promise<void>((resolve) => {
    sending.once('close', () => {
      resolve();
    });
  });

  const { status } = await upload(aylin, board, pictures.png);

  expect(status).toBe(201);
  expect(await rowsOf(board)).toHaveLength(1);
});

/** Pretends that there is only so much room left on the board. */
async function fillUp(board: Id, bytesLeft: number): Promise<void> {
  await server.database
    .insertInto('media')
    .values({
      id: randomUUID(),
      board_id: board,
      type: 'image/png',
      width: 1,
      height: 1,
      bytes: 500 * mebibyte - bytesLeft,
      sha256: Buffer.alloc(32),
      created_at: new Date(),
    })
    .execute();
}

it('B8: with the space of the board used up should refuse the next picture', async () => {
  const board = await aylin.createBoard();
  const elsewhere = await aylin.createBoard();
  await upload(aylin, elsewhere, pictures.png);
  const [{ bytes: size } = { bytes: 0 }] = await rowsOf(elsewhere);
  await fillUp(board, size);

  const results = await Promise.all([1, 2].map(() => upload(aylin, board, pictures.png)));

  expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 507]);
});

/** Names of the files of a board, whether a picture knows them or not. */
function filesOf(board: Id): Promise<string[]> {
  return readdir(join(server.mediaDirectory, board)).catch(() => []);
}

/** Pictures that differ, so that each would be a file of its own. */
function squares(count: number): Promise<Buffer[]> {
  return Promise.all(
    Array.from(Array(count).keys(), (index) =>
      sharp({ create: { width: 8, height: 8, channels: 3, background: { r: index, g: 0, b: 0 } } })
        .png()
        .toBuffer(),
    ),
  );
}

it('B8: with ten pictures under an id that is taken should leave none of their files', async () => {
  const board = await aylin.createBoard();
  const { id } = await upload(aylin, board, pictures.png);
  const statuses: number[] = [];

  for (const picture of await squares(10)) {
    statuses.push((await upload(aylin, board, picture, { id })).status);
  }

  expect(statuses).toEqual(Array(10).fill(409));
  expect(await filesOf(board)).toHaveLength(1);
});

it('B8: with ten pictures for a full board should leave none of their files', async () => {
  const board = await aylin.createBoard();
  await fillUp(board, 0);
  const statuses: number[] = [];

  for (const picture of await squares(10)) {
    statuses.push((await upload(aylin, board, picture)).status);
  }

  expect(statuses).toEqual(Array(10).fill(507));
  expect(await filesOf(board)).toEqual([]);
});

it('B8: with two pictures under one id at once should keep the file of only one', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();

  const answers = await Promise.all(
    [pictures.png, pictures.jpeg].map((picture) => upload(aylin, board, picture, { id })),
  );

  expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 409]);
  expect(await filesOf(board)).toHaveLength(1);
  expect((await show(aylin, board, id)).response.status).toBe(200);
});

it('B8: with a refused picture that is on the board under another id should keep the file', async () => {
  const board = await aylin.createBoard();
  const { id: taken } = await upload(aylin, board, pictures.png);

  const [added, refused] = await Promise.all([
    upload(aylin, board, pictures.jpeg),
    upload(aylin, board, pictures.jpeg, { id: taken }),
  ]);

  expect([added.status, refused.status]).toEqual([201, 409]);
  expect((await show(aylin, board, added.id)).response.status).toBe(200);
});

it.each([
  [
    'the right gone',
    (board: Id) => aylin.request('DELETE', `/api/boards/${board}/access/${other}`),
  ],
  ['the board in the trash', (board: Id) => aylin.request('POST', `/api/boards/${board}/trash`)],
])(
  'B8: with %s while a picture is on its way should leave no file of it',
  async (...[, interrupt]) => {
    const board = await aylin.createBoard();
    await aylin.share(board, other, 'edit');
    await upload(aylin, board, pictures.jpeg);
    const cleaner = server.app.get<ImageCleaner>(IMAGE_CLEANER);
    const clean = cleaner.clean.bind(cleaner);
    const cleaning = vi.spyOn(cleaner, 'clean').mockImplementationOnce(async (bytes) => {
      const cleaned = await clean(bytes);
      await interrupt(board);
      return cleaned;
    });

    const { status } = await upload(jonas, board, pictures.png);

    cleaning.mockRestore();
    expect(status).toBe(404);
    expect(await filesOf(board)).toHaveLength(1);
  },
);

it('B8: with the right gone should keep a file that another picture of the board needs', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, other, 'edit');
  const { id } = await upload(aylin, board, pictures.png);
  const cleaner = server.app.get<ImageCleaner>(IMAGE_CLEANER);
  const clean = cleaner.clean.bind(cleaner);
  const cleaning = vi.spyOn(cleaner, 'clean').mockImplementationOnce(async (bytes) => {
    await aylin.request('DELETE', `/api/boards/${board}/access/${other}`);
    return clean(bytes);
  });

  const { status } = await upload(jonas, board, pictures.png);

  cleaning.mockRestore();
  expect(status).toBe(404);
  expect((await show(aylin, board, id)).response.status).toBe(200);
});

it('B8: with 20 unfinished uploads of one person should take in three and refuse the others at once', async () => {
  const mira = await server.signIn('mira');
  const board = await mira.createBoard();
  const sendings = Array.from({ length: 20 }, () => openUpload(mira, board));
  const statuses: (number | undefined)[] = [];
  for (const sending of sendings) {
    sending.on('response', ({ statusCode }) => {
      statuses.push(statusCode);
    });
    sending.write(pictures.png.subarray(0, 100));
  }

  await vi.waitUntil(() => statuses.length >= 17, { timeout: 10_000 });

  expect(statuses).toEqual(Array(17).fill(429));
  for (const sending of sendings) sending.destroy();
  await vi.waitUntil(async () => (await upload(mira, board, pictures.png)).status === 201, {
    timeout: 10_000,
    interval: 500,
  });
});

it('B8: with 60 uploads in a minute should refuse more until the minute is over', async () => {
  const emil = await server.signIn('emil');
  const board = await emil.createBoard();
  const send = async () => (await upload(emil, board, Buffer.from('no picture'))).status;
  await Promise.all(Array.from({ length: 60 }, send));

  const during = await send();

  server.advanceTime(61_000);
  expect([during, await send()]).toEqual([429, 415]);
});

const unknownType = { status: 415, body: { code: 'unsupported_media_type' } };
const damaged = { status: 422, body: { code: 'invalid_image' } };

it.each([
  ['a drawing', Buffer.from('<svg/>'), 'image/png', unknownType],
  ['a type that is not allowed', pictures.png, 'image/gif', unknownType],
  ['a damaged picture', pictures.png.subarray(0, 300), 'image/png', damaged],
  ['nothing', Buffer.alloc(0), 'image/png', unknownType],
])('B9: with %s should store nothing', async (...[, picture, type, refusal]) => {
  const board = await aylin.createBoard();

  const refused = await upload(aylin, board, picture, { type });

  expect(refused).toMatchObject(refusal);
  expect(await rowsOf(board)).toEqual([]);
});

it('with a picture on a board should deliver it so that it can do nothing on its own', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await upload(aylin, board, pictures.png, { id });

  const [stored] = await rowsOf(board);

  const { response, bytes } = await show(aylin, board, id);

  expect(response.status).toBe(200);
  expect(createHash('sha256').update(bytes).digest()).toEqual(stored?.sha256);
  expect(Object.fromEntries(response.headers)).toMatchObject({
    'content-type': 'image/png',
    // Nothing may stay in the browser for whoever uses it next.
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; sandbox",
    'cross-origin-resource-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
  });
});

it('with a picture the browser already has should not send it again', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await upload(aylin, board, pictures.webp, { id });
  const { response: first } = await show(aylin, board, id);

  const { response, bytes } = await show(aylin, board, id, {
    'if-none-match': first.headers.get('etag') ?? '',
  });

  expect(response.status).toBe(304);
  expect(bytes).toHaveLength(0);
});

it('ZUG-10 AK3: with the right withdrawn should not confirm a picture the browser has', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await upload(aylin, board, pictures.png, { id });
  await aylin.share(board, other, 'view');
  const { response: before } = await show(jonas, board, id);
  await aylin.request('DELETE', `/api/boards/${board}/access/${other}`);

  const { response } = await show(jonas, board, id, {
    'if-none-match': before.headers.get('etag') ?? '',
  });

  expect(before.status).toBe(200);
  expect(response.status).toBe(404);
});

it('with the file gone should say that it is unavailable and keep the board working', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await upload(aylin, board, pictures.png, { id });
  await rm(join(server.mediaDirectory, board), { recursive: true });

  const { response } = await show(aylin, board, id);

  expect(response.status).toBe(503);
  expect((await aylin.request('GET', `/api/boards/${board}`)).status).toBe(200);
});

it.each(['not-an-id', randomUUID()])(
  'with the unknown picture %s should answer 404',
  async (id) => {
    const { response } = await show(aylin, await aylin.createBoard(), id);

    expect(response.status).toBe(404);
  },
);

it('with a picture that is there already sent again should not sum up what the organization has', async () => {
  const board = await aylin.createBoard();
  const { id } = await upload(aylin, board, pictures.png);
  const summing = vi.spyOn(StorageUsage.prototype, 'aroundBoard');

  const { status } = await upload(aylin, board, pictures.png, { id });

  expect(status).toBeLessThan(300);
  expect(summing).not.toHaveBeenCalled();
  summing.mockRestore();
});
