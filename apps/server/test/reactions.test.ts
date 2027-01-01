import { randomUUID } from 'node:crypto';
import { keysOf, type Id, type Operation } from '@zukumi/model';
import {
  boardReactionsSchema,
  clearedReactionsSchema,
  problemSchema,
  noteReactionsSchema,
  reactingPeopleSchema,
  type BoardReactions,
} from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let first: TestServer;
let second: TestServer;
/** Owns the boards. */
let aylin: Client;
/** May edit, on the second instance. */
let jonas: Client;
/** May comment. */
let mira: Client;
/** May only view. */
let emil: Client;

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

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function change(board: Id, ...operations: Operation[]): Promise<void> {
  const connection = await LiveConnection.join(aylin, board);
  connection.send({ type: 'transactions', transactions: [transaction(...operations)] });
  const { results } = await connection.next('results');
  connection.socket.terminate();
  if (results[0]?.status !== 'accepted') throw new Error('The change was refused');
}

async function boardWithNote(): Promise<{ board: Id; note: Id }> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'comment');
  await aylin.share(board, accountOf('emil'), 'view');
  const note = randomUUID();
  await change(board, newNote(note));
  return { board, note };
}

function react(client: Client, board: Id, note: Id, emoji = 'heart') {
  return client.request('PUT', `/api/boards/${board}/reactions/${note}`, { body: { emoji } });
}

function reactionsFor(client: Client, board: Id): Promise<BoardReactions> {
  return client.get(`/api/boards/${board}/reactions`, boardReactionsSchema);
}

async function clear(board: Id, ...objects: Id[]): Promise<Id> {
  const path = `/api/boards/${board}/reactions/clear`;
  const { body } = await jonas.request('POST', path, { body: { objects } });
  return clearedReactionsSchema.parse(body).id;
}

function repeat(board: Id, repeated: Id, ...objects: Id[]) {
  const path = `/api/boards/${board}/reactions/clear`;
  return jonas.request('POST', path, { body: { objects, repeated } });
}

function restore(board: Id, step: Id) {
  return jonas.request('DELETE', `/api/boards/${board}/reactions/clear/${step}`);
}

it('NOT-08 AK2: with reactions of several people should show the numbers and the own one', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note, 'heart');
  await react(jonas, board, note, 'heart');
  await react(aylin, board, note, 'idea');

  const [forMira, forEmil] = [await reactionsFor(mira, board), await reactionsFor(emil, board)];

  const counts = { heart: 2, idea: 1 };
  expect(forMira.notes).toEqual([{ object: note, counts, own: 'heart' }]);
  expect(forEmil.notes).toEqual([{ object: note, counts, own: null }]);
});

it('NOT-08 AK2: with a second reaction should replace the first one', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note, 'heart');

  const { body } = await react(mira, board, note, 'laugh');

  expect(noteReactionsSchema.parse(body)).toEqual({
    object: note,
    counts: { laugh: 1 },
    own: 'laugh',
  });
});

it('ZFL-09 AK3: with a protected note should take and give back reactions like any other', async () => {
  const { board, note } = await boardWithNote();
  await change(board, { op: 'set', object: note, props: { protected: true } });

  const given = [await react(jonas, board, note), await react(mira, board, note)];
  const taken = await mira.request('DELETE', `/api/boards/${board}/reactions/${note}`);

  expect([...given, taken].map(({ status }) => status)).toEqual([200, 200, 200]);
  expect((await reactionsFor(emil, board)).notes).toMatchObject([{ counts: { heart: 1 } }]);
});

it('NOT-08 AK2: with the reaction withdrawn should show none', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note);

  const { body } = await mira.request('DELETE', `/api/boards/${board}/reactions/${note}`);

  expect(body).toEqual({ object: note, counts: {}, own: null });
  expect((await reactionsFor(emil, board)).notes).toEqual([]);
});

it('NOT-08 AK2: with the names requested should tell who has reacted', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note, 'question');

  const { people } = await emil.get(`/api/boards/${board}/reactions/${note}`, reactingPeopleSchema);

  expect(people).toMatchObject([{ person: { id: accountOf('mira') }, emoji: 'question' }]);
});

it('with the note deleted should show its reactions only after it is back', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note);
  await change(board, { op: 'delete', object: note });
  const whileGone = await reactionsFor(emil, board);

  await change(board, { op: 'restore', object: note });

  expect(whileGone.notes).toEqual([]);
  expect((await reactionsFor(emil, board)).notes).toHaveLength(1);
});

it('WRK-14 AK1: with the reactions cleared should hide those of everybody', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note);
  await react(aylin, board, note);

  await clear(board, note);

  expect((await reactionsFor(mira, board)).notes).toEqual([]);
});

it.each([{ locked: true }, { protected: true }])(
  'WRK-14 AK3: with a note that is %o should leave its reactions alone',
  async (props) => {
    const { board, note } = await boardWithNote();
    await react(mira, board, note);
    await change(board, { op: 'set', object: note, props });

    await clear(board, note);

    expect((await reactionsFor(mira, board)).notes).toMatchObject([{ counts: { heart: 1 } }]);
  },
);

it.each([
  ['a note with reactions', (note: Id) => [note]],
  ['nothing but texts', () => []],
])('SVE-03 AK4: with a round running should refuse to clear %s', async (...[, chosen]) => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note);
  await beginRound(first, board);

  const { status, body } = await jonas.request('POST', `/api/boards/${board}/reactions/clear`, {
    body: { objects: chosen(note) },
  });

  expect([status, problemSchema.parse(body).code]).toEqual([409, 'round_running']);
  expect((await reactionsFor(mira, board)).notes).toHaveLength(1);
});

it('WRK-14 AK2: with the clearing undone should show them again', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note, 'heart');
  const step = await clear(board, note);

  const { status } = await restore(board, step);

  expect(status).toBe(204);
  expect((await reactionsFor(mira, board)).notes).toEqual([
    { object: note, counts: { heart: 1 }, own: 'heart' },
  ]);
});

it('WRK-14 AK2: with a new reaction since the clearing should keep it', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note, 'heart');
  await react(aylin, board, note, 'heart');
  const step = await clear(board, note);
  await react(mira, board, note, 'laugh');

  await restore(board, step);

  expect((await reactionsFor(mira, board)).notes).toEqual([
    { object: note, counts: { heart: 1, laugh: 1 }, own: 'laugh' },
  ]);
});

it('WRK-14 AK2: with the clearing repeated should leave the reactions given since the undoing', async () => {
  const { board, note } = await boardWithNote();
  await react(mira, board, note, 'heart');
  await react(aylin, board, note, 'heart');
  const step = await clear(board, note);
  await restore(board, step);
  await react(mira, board, note, 'laugh');

  await repeat(board, step, note);
  const repeated = await reactionsFor(jonas, board);
  await restore(board, step);

  expect(repeated.notes).toMatchObject([{ counts: { laugh: 1 } }]);
  expect((await reactionsFor(jonas, board)).notes).toMatchObject([
    { counts: { heart: 1, laugh: 1 } },
  ]);
});

it('with a step of another board should restore nothing', async () => {
  const [one, other] = [await boardWithNote(), await boardWithNote()];
  await react(mira, one.board, one.note);
  const step = await clear(one.board, one.note);

  await restore(other.board, step);

  expect((await reactionsFor(mira, one.board)).notes).toEqual([]);
});

it('with something that is no note should refuse the reaction', async () => {
  const { board } = await boardWithNote();

  const { status } = await react(mira, board, randomUUID());

  expect(status).toBe(404);
});

it('NOT-08 AK2: with a reaction on one instance should tell the other one', async () => {
  const { board, note } = await boardWithNote();
  const observer = await LiveConnection.join(jonas, board);

  await react(mira, board, note);

  const { area } = await observer.next('changed');
  observer.socket.terminate();
  expect(area).toBe('reactions');
});

const requests = {
  list: ['GET', '', undefined],
  names: ['GET', '/{note}', undefined],
  react: ['PUT', '/{note}', { emoji: 'heart' }],
  withdraw: ['DELETE', '/{note}', undefined],
  clear: ['POST', '/clear', { objects: [randomUUID()] }],
  restore: ['DELETE', `/clear/${randomUUID()}`, undefined],
} as const;
type RequestName = keyof typeof requests;

async function ask(client: Client, name: RequestName, board: Id, note: Id): Promise<number> {
  const [method, path, body] = requests[name];
  const { status } = await client.request(
    method,
    `/api/boards/${board}/reactions${path.replace('{note}', note)}`,
    { ...(body !== undefined && { body }) },
  );
  return status;
}

it.each<[RequestName, { view: number; comment: number; edit: number }]>([
  ['list', { view: 200, comment: 200, edit: 200 }],
  ['names', { view: 200, comment: 200, edit: 200 }],
  ['react', { view: 403, comment: 200, edit: 200 }],
  ['withdraw', { view: 403, comment: 200, edit: 200 }],
  ['clear', { view: 403, comment: 403, edit: 201 }],
  ['restore', { view: 403, comment: 403, edit: 204 }],
])('ZUG-11 AK1: with the request "%s" should answer by right', async (name, expected) => {
  const { board, note } = await boardWithNote();

  const answers = {
    view: await ask(emil, name, board, note),
    comment: await ask(mira, name, board, note),
    edit: await ask(jonas, name, board, note),
  };

  expect(answers).toEqual(expected);
});

it.each(keysOf(requests))(
  'ZUG-10 AK2: with the request "%s" and no access should answer as if there was no board',
  async (name) => {
    const board = await aylin.createBoard();

    const status = await ask(emil, name, board, randomUUID());

    expect(status).toBe(404);
  },
);
