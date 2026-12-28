import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  PROTOCOL_VERSION,
  withheldListSchema,
  type Id,
  type Operation,
} from '@zukumi/model';
import { boardReportsSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { newNote, newText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let first: TestServer;
let second: TestServer;
/** Owns the boards. */
let aylin: Client;
/** May moderate, on the second instance. */
let jonas: Client;
/** May comment. */
let mira: Client;
/** May only view. */
let emil: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas, mira, emil] = await Promise.all([
    first.signIn('aylin'),
    second.signIn('jonas'),
    first.signIn('mira'),
    first.signIn('emil'),
  ]);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

async function change(board: Id, ...operations: Operation[]): Promise<void> {
  const connection = await join(aylin, board);
  connection.send({ type: 'transactions', transactions: [transaction(...operations)] });
  const { results } = await connection.next('results');
  if (results[0]?.status !== 'accepted') throw new Error('The change was refused');
}

async function boardWithNote(): Promise<{ board: Id; note: Id }> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'comment');
  await aylin.share(board, accountOf('emil'), 'view');
  const note = randomUUID();
  await change(board, newNote(note), newText(note, 'Something rude'));
  return { board, note };
}

function report(client: Client, board: Id, object: Id) {
  return client.request('POST', `/api/boards/${board}/reports`, { body: { object } });
}

async function reportsOn(board: Id) {
  const { reports } = await jonas.get(`/api/boards/${board}/reports`, boardReportsSchema);
  return reports;
}

function objectsOn(board: Id) {
  return emil
    .get(`/api/boards/${board}/document`, boardDocumentSchema)
    .then(({ objects }) => objects.map(({ id }) => id));
}

function hide(client: Client, board: Id, object: Id) {
  return client.request('POST', `/api/boards/${board}/objects/${object}/hide`);
}

function show(client: Client, board: Id, object: Id) {
  return client.request('POST', `/api/boards/${board}/objects/${object}/show`);
}

it('ZUS-11 AK2: with the object hidden should take it from the board and keep the report', async () => {
  const { board, note } = await boardWithNote();
  await report(emil, board, note);

  const { status } = await hide(jonas, board, note);

  // A new report only shows up some minutes later.
  for (const server of [first, second]) server.advanceTime(5 * 60_000);
  expect(status).toBe(204);
  expect(await objectsOn(board)).toEqual([]);
  expect(await reportsOn(board)).toMatchObject([{ object: note, isHidden: true }]);
});

it('ZUS-11 AK2: with the object hidden should let the moderator look at it', async () => {
  const { board, note } = await boardWithNote();
  await hide(jonas, board, note);

  const [moderator, other] = await Promise.all(
    [jonas, mira].map((client) => client.get(`/api/boards/${board}/withheld`, withheldListSchema)),
  );

  expect(moderator?.parts).toMatchObject([{ type: 'object', id: note, objects: [{ id: note }] }]);
  expect(other?.parts).toEqual([]);
});

it('with a hidden object shown again should bring it back', async () => {
  const { board, note } = await boardWithNote();
  await hide(jonas, board, note);

  const { status } = await show(jonas, board, note);

  expect(status).toBe(204);
  expect(await objectsOn(board)).toEqual([note]);
});

it('with a hidden object should tell a browser that comes back that it is gone', async () => {
  const { board, note } = await boardWithNote();
  const { epoch, seq } = await emil.get(`/api/boards/${board}/document`, boardDocumentSchema);
  await hide(jonas, board, note);
  const later = await startServer({ databaseUrl: first.databaseUrl });
  const connection = await LiveConnection.open(await later.signIn('emil'), board);

  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq } });

  const { deleted } = await connection.next('catch_up');
  connection.socket.terminate();
  await later.close();
  expect(deleted).toEqual([note]);
});

it.each([
  [
    'hide an object without the right to moderate',
    (board: Id) => hide(mira, board, randomUUID()),
    403,
  ],
  ['hide an object that does not exist', (board: Id) => hide(jonas, board, randomUUID()), 404],
  ['show an object nobody has hidden', (board: Id) => show(jonas, board, randomUUID()), 404],
])('with an attempt to %s should refuse it', async (_case, attempt, status) => {
  const { board } = await boardWithNote();

  const answer = await attempt(board);

  expect(answer.status).toBe(status);
});

it.each([
  ['POST', `/objects/${randomUUID()}/hide`],
  ['POST', `/objects/${randomUUID()}/show`],
])(
  'ZUG-10 AK2: with no access should answer %s %s as if there was no board',
  async (method, path) => {
    const board = await aylin.createBoard();

    const { status } = await emil.request(method, `/api/boards/${board}${path}`);

    expect(status).toBe(404);
  },
);
