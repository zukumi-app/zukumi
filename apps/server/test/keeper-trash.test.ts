import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, kinds, type Id } from '@zukumi/model';
import { boardDetailsSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import type { Client } from './support/client.ts';
import { asKeeper } from './support/keeper.ts';
import { pictures } from './support/pictures.ts';
import { startServer, type TestServer } from './support/server.ts';
import { trashedAtOf } from './support/trash.ts';

const dayMs = 24 * 60 * 60_000;
let server: TestServer;
let aylin: Client;
let keeper: Database;
let files: BoardFiles;

beforeEach(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
  keeper = connect(asKeeper(server.databaseUrl));
  files = new BoardFiles(server.mediaDirectory);
});

afterEach(async () => {
  await keeper.destroy();
  await server.close();
});

/** The run also ends sessions, and the old one has ended meanwhile. */
async function signInAgain(): Promise<void> {
  aylin = await server.signIn('aylin');
}

function pictureOn(board: Id, picture: Id, init: RequestInit = {}): Promise<Response> {
  return fetch(new URL(`/api/boards/${board}/media/${picture}`, server.url), {
    ...init,
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': 'image/png' },
  });
}

async function boardWithPicture(): Promise<{ board: Id; picture: Id }> {
  const board = await aylin.createBoard('Old plans');
  const picture = randomUUID();
  const { status } = await pictureOn(board, picture, {
    method: 'PUT',
    body: new Uint8Array(pictures.png),
  });
  expect(status).toBe(201);
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00000', media: picture };
  await server.app.get(Documents).change(board, () =>
    Promise.resolve({
      operations: [{ op: 'put', object: { id: randomUUID(), kind: 'image', props, texts: {} } }],
      result: null,
    }),
  );
  return { board, picture };
}

it('BRD-05 AK3: with the original deleted should keep the picture of its copy', async () => {
  const { board } = await boardWithPicture();
  const { body } = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'The copy', withVoteResults: false },
  });
  const copy = boardDetailsSchema.parse(body).id;
  await aylin.request('POST', `/api/boards/${board}/trash`);
  await aylin.request('POST', `/api/boards/${board}/erase`, {
    body: { name: 'Old plans', trashedAt: await trashedAtOf(server.database, board) },
  });

  const executed = await executeNextOrder(keeper, files, new Date());

  const { objects } = await aylin.get(`/api/boards/${copy}/document`, boardDocumentSchema);
  const [image] = objects;
  expect(executed?.failure).toBeNull();
  expect(image?.kind).toBe('image');
  const own = image?.kind === 'image' ? image.props.media : '';
  expect((await pictureOn(copy, own)).status).toBe(200);
});

it('BRD-05 AK1: with a board restored just before its time should keep it with its picture', async () => {
  const { board, picture } = await boardWithPicture();
  await aylin.request('POST', `/api/boards/${board}/trash`);
  await aylin.request('DELETE', `/api/boards/${board}/trash`);
  const later = new Date(Date.now() + 31 * dayMs);

  const result = await runRetentionIfDue(keeper, later);
  const executed = await executeNextOrder(keeper, files, later);
  await signInAgain();

  expect(result?.counts['boards']).toBe(0);
  expect(executed).toBeNull();
  expect((await pictureOn(board, picture)).status).toBe(200);
});

it('BRD-05 AK2: with the deletion ordered by its period should not bring the board back', async () => {
  const { board } = await boardWithPicture();
  await aylin.request('POST', `/api/boards/${board}/trash`);
  await runRetentionIfDue(keeper, new Date(Date.now() + 31 * dayMs));
  await signInAgain();

  const { status } = await aylin.request('DELETE', `/api/boards/${board}/trash`);

  expect(status).toBe(404);
});
