import { randomUUID } from 'node:crypto';
import { limits } from '@zukumi/model';
import { boardVersionSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import { accountOf, startServer } from './support/server.ts';
import {
  advance,
  automaticVersionsOf,
  aylin,
  jonas,
  keep,
  minuteMs,
  prepareTests,
  server,
  sharedBoard,
  textsOf,
  versionsOf,
  write,
} from './history-setup.ts';

prepareTests();

it('SVE-03 AK1: with a name for an automatic version should keep it for good', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);
  await write(board, 'Second');
  const [version] = await automaticVersionsOf(board);

  const { body } = await aylin.request(
    'PATCH',
    `/api/boards/${board}/versions/${version?.id ?? ''}`,
    { body: { name: 'Good start' } },
  );

  expect(body).toMatchObject({ id: version?.id, kind: 'named', name: 'Good start', by: null });
});

it('SVE-03 AK1: with a hundred unnamed versions of people should drop their oldest and none of the server', async () => {
  const board = await sharedBoard();
  const named = await keep(board);
  const old = Array.from({ length: limits.automaticVersions }, () => randomUUID());
  const madeByServer = randomUUID();
  await server.database
    .insertInto('board_version')
    .values(
      [madeByServer, ...old].map((id, index) => ({
        id,
        board_id: board,
        seq: 0,
        kind: 'automatic' as const,
        name: null,
        created_at: new Date(index),
        created_by: id === madeByServer ? null : accountOf('aylin'),
        objects: '[]',
      })),
    )
    .execute();

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: null },
  });

  const rows = await server.database
    .selectFrom('board_version')
    .select('id')
    .where('board_id', '=', board)
    .execute();
  const left = rows.map(({ id }) => id);
  const { id, ...version } = boardVersionSchema.parse(body);
  expect(status).toBe(201);
  expect(version).toMatchObject({
    kind: 'automatic',
    name: null,
    by: { id: accountOf('aylin') },
  });
  expect(new Set(left)).toEqual(new Set([named.id, madeByServer, id, ...old.slice(1)]));
});

it('SVE-03 AK1: with sixty named versions in an hour should refuse more, but never a safeguard', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  const board = await client.createBoard();
  const ask = async (name: string | null) =>
    (await client.request('POST', `/api/boards/${board}/versions`, { body: { name } })).status;
  for (let count = 0; count < 60; count += 1) await ask('Again');
  own.advanceTime(59 * minuteMs);

  const during = [await ask('Too much'), await ask(null)];

  own.advanceTime(2 * minuteMs);
  const after = await ask('Allowed again');
  await own.close();
  expect([...during, after]).toEqual([429, 201, 201]);
});

it('SVE-03 AK1: with more safeguards in a minute than anybody needs should refuse until it is over', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  const board = await client.createBoard();
  const { copy, leave } = await own.app.get(Documents).follow(board, () => undefined);
  const ask = async () => {
    await copy.submit(accountOf('aylin'), [transaction(newNote(randomUUID()))]);
    const { status } = await client.request('POST', `/api/boards/${board}/versions`, {
      body: { name: null },
    });
    return status;
  };
  const usual: number[] = [];
  for (let count = 0; count < 20; count += 1) usual.push(await ask());

  const refused = await ask();

  own.advanceTime(minuteMs);
  const after = await ask();
  leave();
  await own.close();
  expect(new Set(usual)).toEqual(new Set([201]));
  expect([refused, after]).toEqual([429, 201]);
});

it('SVE-03 AK1: with nothing changed since a safeguard should not save the board again', async () => {
  const board = await sharedBoard();
  await write(board, 'Lamps');
  const safeguard = async () => {
    const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
      body: { name: null },
    });
    return boardVersionSchema.parse(body).id;
  };
  const first = await safeguard();

  const second = await safeguard();

  await write(board, 'Shelves');
  const third = await safeguard();
  expect(second).toBe(first);
  expect(third).not.toBe(first);
  expect(await textsOf(board, third)).toEqual(['Lamps', 'Shelves']);
});

it('SVE-03 AK1: with a hundred named versions should refuse another one', async () => {
  const board = await sharedBoard();
  await server.database
    .insertInto('board_version')
    .values(
      Array.from({ length: limits.namedVersions }, (_, index) => ({
        id: randomUUID(),
        board_id: board,
        seq: 0,
        kind: 'named' as const,
        name: `Version ${String(index)}`,
        created_at: new Date(),
        created_by: null,
        objects: '[]',
      })),
    )
    .execute();

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'One more' },
  });

  expect(status).toBe(409);
  expect(body).toMatchObject({ code: 'too_many_versions' });
});

it.each([
  ['edit', 403, 1],
  ['full', 204, 0],
])(
  'SVE-03: with the right "%s" should answer %i to deleting a version',
  async (right, status, left) => {
    const board = await sharedBoard(right);
    const { id } = await keep(board);

    const answer = await jonas.request('DELETE', `/api/boards/${board}/versions/${id}`);

    expect(answer.status).toBe(status);
    expect(await versionsOf(board)).toHaveLength(left);
  },
);

it('VWC-01 AK1: with a version deleted should record who has done it and which one it was, but not its name', async () => {
  const board = await sharedBoard();
  const { id } = await keep(board);
  await aylin.request('DELETE', `/api/boards/${board}/versions/${id}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'before', 'after'])
    .where('action', '=', 'board.version_deleted')
    .where('target_id', '=', board)
    .execute();

  expect(events).toEqual([
    {
      ...{ actor_id: accountOf('aylin'), target_type: 'board' },
      ...{ before: { type: 'version', id }, after: null },
    },
  ]);
});
