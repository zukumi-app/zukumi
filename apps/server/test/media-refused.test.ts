import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { ImageCleaner } from '../src/media/image-cleaner.ts';
import type { MediaStore } from '../src/media/media-store.ts';
import { IMAGE_CLEANER, MEDIA_STORE } from '../src/tokens.ts';
import { deleteLeftFiles, executeOrders } from './support/clean-up.ts';
import type { Client } from './support/client.ts';
import { pictures } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { show, upload } from './support/uploads.ts';

const other = accountOf('jonas');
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

function filesOf(board: Id): Promise<string[]> {
  return readdir(join(server.mediaDirectory, board)).catch(() => []);
}

const withdraw = (board: Id): Promise<unknown> =>
  aylin.request('DELETE', `/api/boards/${board}/access/${other}`);

const eraseBoard = (board: Id): Promise<unknown> =>
  server.database.deleteFrom('board').where('id', '=', board).execute();

/** Uploads the picture while something happens to the board, before the picture gets there. */
async function uploadDuring(client: Client, board: Id, interrupt: (board: Id) => Promise<unknown>) {
  const cleaner = server.app.get<ImageCleaner>(IMAGE_CLEANER);
  const clean = cleaner.clean.bind(cleaner);
  const cleaning = vi.spyOn(cleaner, 'clean').mockImplementationOnce(async (bytes) => {
    const cleaned = await clean(bytes);
    await interrupt(board);
    return cleaned;
  });
  const answer = await upload(client, board, pictures.png);
  cleaning.mockRestore();
  return answer;
}

it.each([
  ['the right gone', withdraw],
  ['the board in the trash', (board: Id) => aylin.request('POST', `/api/boards/${board}/trash`)],
])(
  'B8: with %s while a picture is on its way should show it to nobody and delete its file in the clean-up',
  async (...[, interrupt]) => {
    const board = await aylin.createBoard();
    await aylin.share(board, other, 'edit');
    const { id: kept } = await upload(aylin, board, pictures.jpeg);

    const { id, status } = await uploadDuring(jonas, board, interrupt);

    const shown = await Promise.all([aylin, jonas].map((client) => show(client, board, id)));
    const known = await server.database
      .selectFrom('media')
      .select('id')
      .where('board_id', '=', board)
      .execute();
    expect([status, ...shown.map(({ response }) => response.status)]).toEqual([404, 404, 404]);
    expect(known).toEqual([{ id: kept }]);
    await deleteLeftFiles(server);
    expect(await filesOf(board)).toHaveLength(1);
  },
);

it('B8: with the board deleted for good before a picture is stored should store nothing', async () => {
  const board = await aylin.createBoard();

  const { status } = await uploadDuring(aylin, board, eraseBoard);

  expect(status).toBe(404);
  expect(await filesOf(board)).toEqual([]);
});

it('B8: with the board deleted for good while a picture is stored should delete its file soon', async () => {
  const board = await aylin.createBoard();
  const store = server.app.get<MediaStore>(MEDIA_STORE);
  const put = store.put.bind(store);
  const storing = vi.spyOn(store, 'put').mockImplementationOnce(async (key, bytes) => {
    await put(key, bytes);
    await eraseBoard(board);
  });

  const { status } = await upload(aylin, board, pictures.png);

  storing.mockRestore();
  expect(await filesOf(board)).toHaveLength(1);
  await executeOrders(server, new Date(Date.now() + 2 * 60 * 60_000));
  expect(status).toBe(404);
  expect(await filesOf(board)).toEqual([]);
});

it('B8: with a refused picture sent again by somebody else should keep it through the clean-up', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, other, 'edit');
  await uploadDuring(jonas, board, withdraw);

  const { id } = await upload(aylin, board, pictures.png);

  await deleteLeftFiles(server);
  expect((await show(aylin, board, id)).response.status).toBe(200);
});

it('B8: with the right gone should keep a file that another picture of the board needs', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, other, 'edit');
  const { id } = await upload(aylin, board, pictures.png);

  const { status } = await uploadDuring(jonas, board, withdraw);

  expect(status).toBe(404);
  await deleteLeftFiles(server);
  expect((await show(aylin, board, id)).response.status).toBe(200);
});
