import type { Id } from '@zukumi/model';
import { boardDetailsSchema, problemSchema, type BoardView } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Answer, Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const startView: BoardView = { center: { x: 120, y: -80 }, zoom: 0.5 };
let server: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterAll(async () => {
  await server.close();
});

function change(client: Client, board: Id, body: unknown, version = 1): Promise<Answer> {
  return client.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body,
  });
}

it('ZFL-02 AK6: with a start view set should tell it to everybody', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');

  await change(aylin, board, { startView });

  const details = await jonas.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(details).toMatchObject({ startView, version: 2, name: 'Test board', view: null });
});

it('ZFL-02 AK6: with the start view removed should have none', async () => {
  const board = await aylin.createBoard();
  await change(aylin, board, { startView });

  const { body } = await change(aylin, board, { startView: null }, 2);

  expect(boardDetailsSchema.parse(body).startView).toBeNull();
});

it('ZFL-02 AK6: with only the name changed should keep the start view', async () => {
  const board = await aylin.createBoard();
  await change(aylin, board, { startView });

  const { body } = await change(aylin, board, { name: 'New name' }, 2);

  expect(boardDetailsSchema.parse(body)).toMatchObject({ name: 'New name', startView });
});

it('with a start view that no camera can show should refuse it', async () => {
  const board = await aylin.createBoard();

  const { body } = await change(aylin, board, { startView: { ...startView, zoom: 0 } });

  expect(problemSchema.parse(body).code).toBe('invalid_request');
});
