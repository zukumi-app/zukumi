import { randomUUID } from 'node:crypto';
import {
  boardVersionSchema,
  deletedPageSchema,
  kinds,
  versionContentsSchema,
  type BoardObject,
  type BoardVersion,
  type Id,
  type Operation,
} from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const secret = 'Zwirbelkranz';
/** Until everybody may see again what somebody has shown. */
const showingDelayMs = 1_000;
let server: TestServer;
/** Owns the boards. */
let aylin: Client;
/** Moderates and hides the frame. */
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterAll(async () => {
  await server.close();
});

async function work(board: Id, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('A change was refused');
}

async function objectsOn(board: Id): Promise<readonly BoardObject[]> {
  return (await server.app.get(Documents).open(board)).objects;
}

async function keep(board: Id): Promise<BoardVersion> {
  const path = `/api/boards/${board}/versions`;
  const { body } = await aylin.request('POST', path, { body: { name: 'Milestone' } });
  return boardVersionSchema.parse(body);
}

async function ask(board: Id, frame: Id, action: 'hide' | 'show'): Promise<void> {
  const path = `/api/boards/${board}/frames/${frame}/${action}`;
  const { status } = await jonas.request('POST', path);
  if (status !== 204) throw new Error(`The server refused to ${action} the contents`);
}

async function restore(board: Id, version: Id): Promise<number> {
  const path = `/api/boards/${board}/versions/${version}/restore`;
  return (await aylin.request('POST', path)).status;
}

function contentsOf(client: Client, board: Id, version: Id) {
  return client.get(`/api/boards/${board}/versions/${version}`, versionContentsSchema);
}

function deletedOn(client: Client, board: Id) {
  return client.get(`/api/boards/${board}/deleted`, deletedPageSchema);
}

/** A frame with two notes, one of which is deleted after the version. Nothing is hidden yet. */
async function prepare() {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const [frame, inside, deleted, outside] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const place = { x: 0, y: 0, width: 2_000, height: 1_000, order: 'V00001' };
  await work(
    board,
    {
      op: 'create',
      object: frame,
      kind: 'frame',
      props: { ...kinds.frame.defaults(), ...place },
    },
    newNote(inside, { x: 50, y: 50, parent: frame, order: 'V00002' }),
    newText(inside, secret),
    newNote(deleted, { x: 400, y: 50, parent: frame, order: 'V00003' }),
    newText(deleted, secret),
    newNote(outside, { x: 5_000, order: 'V00004' }),
    newText(outside, 'For everybody'),
  );
  const version = await keep(board);
  await work(board, { op: 'delete', object: deleted });
  return { board, frame, inside, deleted, outside, version: version.id };
}

const idsOf = (objects: readonly BoardObject[]): Id[] => objects.map(({ id }) => id);

it('WRK-13 AK2: with a version from before should show nobody what is hidden now', async () => {
  const { board, frame, outside, version } = await prepare();
  const before = await contentsOf(jonas, board, version);
  await ask(board, frame, 'hide');

  const seen = await Promise.all(
    [aylin, jonas].map((client) => contentsOf(client, board, version)),
  );

  expect(before.objects).toHaveLength(4);
  expect(seen.map(({ objects }) => idsOf(objects))).toEqual([[outside], [outside]]);
  expect(JSON.stringify(seen)).not.toContain(secret);
});

it('WRK-13 AK2: with a version from before opened as a new board should leave out what is hidden', async () => {
  const { board, frame, version } = await prepare();
  await ask(board, frame, 'hide');

  const { status, body } = await jonas.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'As it was', withVoteResults: false, version },
  });

  const objects = await objectsOn((body as { id: Id }).id);
  expect(status).toBe(201);
  expect(objects.map(({ kind }) => kind)).toEqual(['note']);
  expect(JSON.stringify(objects)).not.toContain(secret);
});

it('WRK-13 AK2: with something deleted from a frame before it was hidden should no longer list it', async () => {
  const { board, frame, deleted } = await prepare();
  const before = await deletedOn(jonas, board);
  await ask(board, frame, 'hide');

  const seen = await Promise.all([aylin, jonas].map((client) => deletedOn(client, board)));

  expect(before.items.flatMap(({ ids }) => ids)).toEqual([deleted]);
  expect(seen.map(({ items }) => items)).toEqual([[], []]);
});

it.each([
  ['frame', 'in one step', true],
  ['frame', 'one after the other', false],
  ['stack', 'one after the other', false],
] as const)(
  'WRK-13 AK2: with a note and the %s around it deleted %s should list neither',
  async (kind, _order, isTogether) => {
    const { board, frame } = await prepare();
    const [holder, note] = [randomUUID(), randomUUID()];
    const place = { x: 100, y: 100, parent: frame, order: 'V00005' };
    const create: Operation =
      kind === 'frame'
        ? { op: 'create', object: holder, kind, props: { ...kinds.frame.defaults(), ...place } }
        : { op: 'create', object: holder, kind, props: { ...kinds.stack.defaults(), ...place } };
    await work(
      board,
      create,
      newNote(note, { x: 150, y: 150, parent: holder, order: 'V00006' }),
      newText(note, secret),
    );
    const gone: Operation[] = [note, holder].map((object) => ({ op: 'delete', object }));
    for (const step of isTogether ? [gone] : gone.map((each) => [each])) {
      await work(board, ...step);
    }
    await ask(board, frame, 'hide');

    const { items } = await deletedOn(aylin, board);

    expect(items).toEqual([]);
  },
);

it('WRK-13 AK4: with a version brought back should leave a hidden frame and its contents alone', async () => {
  const { board, frame, inside, outside, version } = await prepare();
  await ask(board, frame, 'hide');
  await work(board, { op: 'delete', object: outside });

  const status = await restore(board, version);

  const during = await objectsOn(board);
  await ask(board, frame, 'show');
  server.advanceTime(showingDelayMs);
  expect(status).toBeLessThan(300);
  expect(idsOf(during).toSorted()).toEqual([frame, outside].toSorted());
  expect(JSON.stringify(during)).not.toContain(secret);
  expect(idsOf(await objectsOn(board)).toSorted()).toEqual([frame, inside, outside].toSorted());
});

it('WRK-13 AK5: with a version from the time in between should not hide the frame again', async () => {
  const { board, frame, outside } = await prepare();
  await ask(board, frame, 'hide');
  const version = await keep(board);
  await ask(board, frame, 'show');
  server.advanceTime(showingDelayMs);
  await work(board, { op: 'delete', object: outside });

  const status = await restore(board, version.id);

  const objects = await objectsOn(board);
  expect(status).toBeLessThan(300);
  expect(objects.find(({ id }) => id === frame)?.props).toMatchObject({ isVeiled: false });
});
