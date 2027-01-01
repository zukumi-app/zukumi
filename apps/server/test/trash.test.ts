import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  boardPageSchema,
  createdLinkSchema,
  trashPageSchema,
  type TrashedBoard,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { discardUnusedBoards } from '../src/keeper/unused-boards.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { asKeeper } from './support/keeper.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { trashedAtOf } from './support/trash.ts';

const dayMs = 24 * 60 * 60 * 1000;
let server: TestServer;
let other: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  other = await startServer({ databaseUrl: server.databaseUrl });
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterAll(async () => {
  await Promise.all([server.close(), other.close()]);
});

const discard = (client: Client, board: Id) => client.request('POST', `/api/boards/${board}/trash`);
const restore = (client: Client, board: Id) =>
  client.request('DELETE', `/api/boards/${board}/trash`);

/** Confirms what the list shows right now, or what it has shown before. */
async function erase(client: Client, board: Id, name: string, trashedAt?: string): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/erase`, {
    body: { name, trashedAt: trashedAt ?? (await trashedAtOf(server.database, board)) },
  });
}

async function discardedBoard(name = 'Test board'): Promise<Id> {
  const board = await aylin.createBoard(name);
  await discard(aylin, board);
  return board;
}

async function findInTrash(client: Client, board: Id): Promise<TrashedBoard | undefined> {
  const { items } = await client.get('/api/trash', trashPageSchema);
  return items.find(({ id }) => id === board);
}

async function ordersFor(board: Id): Promise<unknown[]> {
  return server.database
    .selectFrom('deletion_order')
    .select(['kind', 'target', 'ordered_by', 'finished_at'])
    .where('board_id', '=', board)
    .execute();
}

it('BRD-05 AK1: with a board in the trash should name the end of its period', async () => {
  const board = await discardedBoard('Old plans');

  const found = await findInTrash(aylin, board);

  expect(found).toMatchObject({
    name: 'Old plans',
    place: { type: 'personal', owner: { id: accountOf('aylin') } },
    isErasing: false,
  });
  const { trashedAt, deletionAt } = found ?? { trashedAt: '', deletionAt: '' };
  expect(Date.parse(deletionAt) - Date.parse(trashedAt)).toBe(30 * dayMs);
});

it('VWC-05 AK2: with a shorter period of the organization should name the earlier end', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  const board = await client.createBoard();
  await discard(client, board);
  await own.database.updateTable('organization').set({ trash_days: 7 }).execute();

  const found = await findInTrash(client, board);

  await own.close();
  const { trashedAt, deletionAt } = found ?? { trashedAt: '', deletionAt: '' };
  expect(Date.parse(deletionAt) - Date.parse(trashedAt)).toBe(7 * dayMs);
});

it('BRD-05 AK1: with more boards in the trash than fit on a page should list each exactly once, and none of others', async () => {
  const own = await startServer();
  const [client, stranger] = [await own.signIn('aylin'), await own.signIn('jonas')];
  const [example, foreign] = [await client.createBoard(), await stranger.createBoard()];
  // The page ends among boards that were thrown away at the same moment.
  const dayOf = (index: number): number => {
    if (index < 90) return 3;
    return index < 130 ? 2 : 1;
  };
  const at = (index: number) => new Date(Date.UTC(2026, 11, dayOf(index)));
  const ids = Array.from({ length: 150 }, () => randomUUID());
  await sql`
    insert into board
      (id, organization_id, owner_id, created_by, creation_key, name, language, epoch, trashed_at)
    select new.id, organization_id, owner_id, created_by, gen_random_uuid(), 'Old', language,
      gen_random_uuid(), new.at
    from board, unnest(${ids}::uuid[], ${Array.from(ids.keys(), at)}::timestamptz[]) as new (id, at)
    where board.id = ${example}
  `.execute(own.database);
  await own.database
    .updateTable('board')
    .set({ trashed_at: at(100) })
    .where('id', '=', foreign)
    .execute();

  const first = await client.get('/api/trash', trashPageSchema);
  const second = await client.get(`/api/trash?cursor=${first.next ?? ''}`, trashPageSchema);

  await own.close();
  const found = [...first.items, ...second.items];
  expect([first.items.length, second.items.length, second.next]).toEqual([100, 50, null]);
  expect(found.map(({ id }) => id).toSorted()).toEqual(ids.toSorted());
  const times = found.map(({ trashedAt }) => trashedAt);
  expect(times).toEqual(times.toSorted().toReversed());
});

it('BRD-05 AK1: with a board in the trash should not find it anywhere else', async () => {
  const board = await discardedBoard();

  const answers = await Promise.all(
    ['', '/document', '/preview', '/people', '/access', '/workshop', '/votes'].map((path) =>
      aylin.request('GET', `/api/boards/${board}${path}`),
    ),
  );

  const { items } = await aylin.get('/api/boards', boardPageSchema);
  expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 404));
  expect(items.map(({ id }) => id)).not.toContain(board);
});

it('BRD-05 AK1: with a board brought back should have all contents and rights again', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const note = randomUUID();
  const live = await LiveConnection.join(aylin, board);
  live.send({ type: 'transactions', transactions: [transaction(newNote(note))] });
  await live.next('results');
  await discard(aylin, board);

  const { status } = await restore(aylin, board);

  const { body } = await jonas.request('GET', `/api/boards/${board}/document`);
  expect(status).toBe(204);
  expect(body).toMatchObject({ objects: [{ id: note }] });
  expect(await findInTrash(aylin, board)).toBeUndefined();
});

it('BRD-05 AK1: with somebody on the board on another instance should end the connection', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const live = await LiveConnection.join(await other.signIn('jonas'), board);

  await discard(aylin, board);

  await expect(live.next('bye')).resolves.toMatchObject({ reason: 'no_access' });
});

it.each(['view', 'comment', 'edit'] as const)(
  'BRD-05 AK1: with the right "%s" should not put a board into the trash',
  async (right) => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('jonas'), right);

    const { status } = await discard(jonas, board);

    expect(status).toBe(403);
    expect((await aylin.request('GET', `/api/boards/${board}`)).status).toBe(200);
  },
);

it('BRD-05 AK1: with the right to edit should neither bring the board back nor delete it', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await discard(aylin, board);

  const answers = [await restore(jonas, board), await erase(jonas, board, 'Test board')];

  expect(answers.map(({ status }) => status)).toEqual([403, 403]);
  expect(await findInTrash(jonas, board)).toBeUndefined();
});

it('BRD-05 AK1: with full access should bring back a board of somebody else', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'full');
  await discard(aylin, board);
  const found = await findInTrash(jonas, board);

  const { status } = await restore(jonas, board);

  expect(found).toMatchObject({ id: board });
  expect(status).toBe(204);
});

it('ZUG-10 AK2: with no access should answer as if there was no board', async () => {
  const board = await discardedBoard();

  const answers = [
    await restore(jonas, board),
    await erase(jonas, board, 'Test board'),
    await discard(jonas, randomUUID()),
  ];

  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
});

it('BRD-05 AK1: with a link to a board in the trash should not tell its name', async () => {
  const board = await aylin.createBoard('Old plans');
  const expiresAt = new Date(Date.now() + dayMs).toISOString();
  const { body } = await aylin.request('POST', `/api/boards/${board}/links`, {
    body: { right: 'view', expiresAt },
  });
  const { token } = createdLinkSchema.parse(body);
  await discard(aylin, board);

  const { status } = await jonas.request('POST', '/api/invitations', { body: { token } });

  expect(status).toBe(404);
});

it('BRD-05 AK3: with the name of the board should order its deletion once', async () => {
  const board = await discardedBoard('Old plans');
  await erase(aylin, board, 'Old plans');

  const { status } = await erase(aylin, board, 'Old plans');

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'action'])
    .where('target_id', '=', board)
    .execute();
  expect(status).toBe(202);
  expect(await ordersFor(board)).toEqual([
    { kind: 'board', target: board, ordered_by: accountOf('aylin'), finished_at: null },
  ]);
  expect(events).toEqual([{ actor_id: accountOf('aylin'), action: 'board.erased' }]);
  expect(await findInTrash(aylin, board)).toMatchObject({ isErasing: true });
});

it('BRD-05 AK3: with a deletion ordered because of the period should still order it once by hand', async () => {
  const board = await discardedBoard('Old plans');
  await server.database
    .insertInto('deletion_order')
    .values({
      id: randomUUID(),
      kind: 'board',
      target: board,
      board_id: board,
      ordered_at: new Date(),
    })
    .execute();

  const first = await erase(aylin, board, 'Old plans');
  const second = await erase(aylin, board, 'Old plans');

  const orders = await server.database
    .selectFrom('deletion_order')
    .select('ordered_by')
    .where('board_id', '=', board)
    .orderBy('ordered_by')
    .execute();
  expect([first.status, second.status]).toEqual([202, 202]);
  expect(orders).toEqual([{ ordered_by: accountOf('aylin') }, { ordered_by: null }]);
});

it('BRD-05 AK3: with another name should order nothing', async () => {
  const board = await discardedBoard('Old plans');

  const { status } = await erase(aylin, board, 'New plans');

  expect(status).toBe(400);
  expect(await ordersFor(board)).toEqual([]);
});

it('BRD-05 AK3: with a board brought back and thrown away again since should order nothing', async () => {
  const board = await discardedBoard('Old plans');
  const shown = await trashedAtOf(server.database, board);
  await restore(aylin, board);
  server.advanceTime(1);
  await discard(aylin, board);

  const { status } = await erase(aylin, board, 'Old plans', shown);

  expect(await ordersFor(board)).toEqual([]);
  expect(status).toBe(412);
});

it('BRD-05 AK3: with a tab that does not say when it was thrown away should ask to look again', async () => {
  const board = await discardedBoard('Old plans');

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/erase`, {
    body: { name: 'Old plans' },
  });

  expect(status).toBe(412);
  expect(body).toMatchObject({ code: 'version_mismatch' });
  expect(await ordersFor(board)).toEqual([]);
});

it('BRD-05 AK3: with a board outside the trash should order nothing', async () => {
  const board = await aylin.createBoard('In use');

  const { status } = await erase(aylin, board, 'In use', new Date().toISOString());

  expect(status).toBe(404);
  expect(await ordersFor(board)).toEqual([]);
});

it('BRD-05 AK3: with the deletion ordered should not bring the board back', async () => {
  const board = await discardedBoard();
  await erase(aylin, board, 'Test board');

  const { status } = await restore(aylin, board);

  expect(status).toBe(404);
  expect(await findInTrash(aylin, board)).toMatchObject({ isErasing: true });
});

it('BRD-05: with a guest should not show a trash', async () => {
  const lotte = await server.signIn('lotte');

  const { status } = await lotte.request('GET', '/api/trash');

  expect(status).toBe(403);
});

it('VWC-05 AK1: with the board just opened and no visit told yet should not go to the trash', async () => {
  const [opened, unused] = [await aylin.createBoard(), await aylin.createBoard()];
  await sql`
    update board set unused_notice_at = now() - interval '91 days',
      last_used_month = date_trunc('month', now() at time zone 'UTC') - interval '28 months'
    where id in (${opened}, ${unused})
  `.execute(server.database);
  await aylin.request('GET', `/api/boards/${opened}/document`);
  const keeper = connect(asKeeper(server.databaseUrl));

  const discarded = await discardUnusedBoards(keeper, new Date(), 1000);

  await keeper.destroy();
  expect(discarded).toBe(1);
  expect((await aylin.request('GET', `/api/boards/${opened}`)).status).toBe(200);
  expect((await aylin.request('GET', `/api/boards/${unused}`)).status).toBe(404);
});
