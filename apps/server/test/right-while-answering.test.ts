import { randomUUID } from 'node:crypto';
import { PROTOCOL_VERSION, type Id } from '@zukumi/model';
import { boardVersionSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import type { CurrentRight } from '../src/access/current-right.ts';
import { Documents } from '../src/document/documents.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { askThread, commentsOf, saying } from './support/talk.ts';

let server: TestServer;
let access: BoardAccess;
let aylin: Client;
/** Loses the right to the board. */
let emil: Client;

beforeAll(async () => {
  server = await startServer();
  access = server.app.get(BoardAccess);
  [aylin, emil] = await Promise.all([server.signIn('aylin'), server.signIn('emil')]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => server.close());

async function boardForEmil(): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'full');
  return board;
}

/** Directly, so that no instance hears about it. */
async function withdraw(board: Id): Promise<void> {
  await server.database
    .deleteFrom('board_access')
    .where('board_id', '=', board)
    .where('account_id', '=', accountOf('emil'))
    .execute();
}

/** Withdraws the right as soon as it has been read once. */
function withdrawAfterCheck(board: Id) {
  const read = access.rightOf.bind(access);
  return vi
    .spyOn(access, 'rightOf')
    .mockImplementationOnce(async (...given): Promise<CurrentRight> => {
      const right = await read(...given);
      await withdraw(board);
      return right;
    });
}

it.each(['document', 'preview', 'versions', 'deleted', 'comments', 'votes', 'workshop'])(
  'ZUG-10 AK2: with the right withdrawn while the answer about %s is built should give none',
  async (path) => {
    const board = await boardForEmil();
    withdrawAfterCheck(board);

    const { status } = await emil.request('GET', `/api/boards/${board}/${path}`);

    expect(status).toBe(404);
  },
);

it('ZUG-10 AK2: with the right withdrawn while a version is read should not show it', async () => {
  const board = await boardForEmil();
  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'First' },
  });
  const { id } = boardVersionSchema.parse(body);
  withdrawAfterCheck(board);

  const { status } = await emil.request('GET', `/api/boards/${board}/versions/${id}`);

  expect(status).toBe(404);
});

it('ZUG-10 AK2: with the right withdrawn after a comment is saved should keep it and tell nothing', async () => {
  const board = await boardForEmil();
  const change = access.change.bind(access);
  vi.spyOn(access, 'change').mockImplementationOnce(async (...given) => {
    const result = await change(...given);
    await withdraw(board);
    return result;
  });

  const { status } = await askThread(emil, board, saying('Hello'));

  expect(status).toBe(404);
  expect((await commentsOf(aylin, board)).threads).toHaveLength(1);
});

it('ZUG-10 AK3: with the right withdrawn while the board is loaded should not send its contents', async () => {
  const board = await boardForEmil();
  const { epoch, seq } = await server.app.get(Documents).open(board);
  const connection = await LiveConnection.open(emil, board);
  await withdraw(board);

  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq } });

  await connection.closed;
  expect(connection.of('bye')).toMatchObject([{ reason: 'no_access' }]);
  expect(connection.of('catch_up')).toEqual([]);
});

it('ZUG-13 AK2: with the right withdrawn while a request is declined should leave it open', async () => {
  const board = await boardForEmil();
  const request = randomUUID();
  await server.database
    .insertInto('access_request')
    .values({
      id: request,
      account_id: accountOf('jonas'),
      asked_for: board,
      day: new Date(),
      board_id: board,
      asked_at: new Date(),
    })
    .execute();
  withdrawAfterCheck(board);

  const { status } = await emil.request('POST', `/api/access-requests/${request}/answer`, {
    body: { right: null },
  });

  const { answered_at: answeredAt } = await server.database
    .selectFrom('access_request')
    .select('answered_at')
    .where('id', '=', request)
    .executeTakeFirstOrThrow();
  expect(status).toBe(404);
  expect(answeredAt).toBeNull();
});

it('ZUG-11 AK1: with the right lowered while an answer is built should build it once more', async () => {
  const board = await boardForEmil();
  const build = vi.fn(async ({ right }: CurrentRight) => {
    if (right === 'full') await aylin.share(board, accountOf('emil'), 'view');
    return right;
  });

  const answer = await access.answer(board, accountOf('emil'), 'view', build);

  expect(answer).toBe('view');
  expect(build).toHaveBeenCalledTimes(2);
});

it('ZUG-11 AK1: with the right changing each time should refuse the answer', async () => {
  const board = await boardForEmil();
  const build = vi.fn(async ({ right }: CurrentRight) => {
    await aylin.share(board, accountOf('emil'), right === 'full' ? 'view' : 'full');
  });

  const answer = access.answer(board, accountOf('emil'), 'view', build);

  await expect(answer).rejects.toMatchObject({ code: 'unavailable' });
  expect(build).toHaveBeenCalledTimes(2);
});
