import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  type BoardDocument,
  type Id,
  type NewObject,
  type TransactionRule,
} from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { BoardCopy, ServerDecision } from '../src/document/board-copy.ts';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { queueBehindLock } from './support/locks.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const holdMs = 600;
/** Asked for every transaction on both instances. */
const guard: { rule: TransactionRule } = { rule: () => null };
let server: TestServer;
let other: TestServer;
let aylin: Client;

beforeAll(async () => {
  server = await startServer();
  other = await startServer({ databaseUrl: server.databaseUrl });
  aylin = await server.signIn('aylin');
  for (const { app } of [server, other]) {
    app.get(Documents).guardWith({
      load: () =>
        Promise.resolve({
          ...{ rulesFor: () => [guard.rule], isUnnamed: false, unnamedRounds: new Set() },
          reservedObjects: 0,
        }),
    });
  }
});

afterAll(async () => {
  await Promise.all([server.close(), other.close()]);
});

async function copyOf(board: Id, instance = server): Promise<BoardCopy> {
  const { copy } = await instance.app.get(Documents).follow(board, () => undefined);
  return copy;
}

function read(board: Id, instance = server): Promise<BoardDocument> {
  return instance.app.get(Documents).open(board);
}

function note(id: Id = randomUUID(), x = 0, parent: Id | null = null): NewObject {
  return {
    id,
    kind: 'note',
    props: { ...kinds.note.defaults(), x, y: 0, order: 'V00000', parent },
    texts: { text: emptyTextField(id) },
  };
}

function put(object: NewObject, shownAt?: Date): ServerDecision<Id> {
  return {
    operations: [{ op: 'put', object }],
    ...(shownAt !== undefined && { shownAt }),
    result: object.id,
  };
}

it('with a change by the server should save it for all instances and answer the caller', async () => {
  const board = await aylin.createBoard();
  const object = note();
  const copy = await copyOf(board);

  const result = await copy.change(() => Promise.resolve(put(object)));

  const [here, there] = await Promise.all([read(board), read(board, other)]);
  expect(result).toBe(object.id);
  expect(here).toMatchObject({ seq: 1, objects: [{ ...object, createdSeq: 1 }] });
  expect(there).toEqual(here);
});

it('with a decision against any change should save nothing', async () => {
  const board = await aylin.createBoard();
  const copy = await copyOf(board);

  const result = await copy.change(() => Promise.resolve({ operations: [], result: 'nothing' }));

  expect(result).toBe('nothing');
  expect((await read(board)).seq).toBe(0);
});

it('with a change of another instance just before should decide on the latest state', async () => {
  const board = await aylin.createBoard();
  const [here, there] = await Promise.all([copyOf(board), copyOf(board, other)]);
  const change = (copy: BoardCopy) => (): Promise<number> =>
    copy.change(({ objects }) => Promise.resolve({ ...put(note()), result: objects.size }));

  const sizes = await queueBehindLock(server.database, board, [change(there), change(here)]);

  expect(sizes).toEqual([0, 1]);
});

it('with a decision that fails should save nothing and go on with the next change', async () => {
  const board = await aylin.createBoard();
  const copy = await copyOf(board);
  const failing = copy.change(async (...[, changes]) => {
    await changes.updateTable('board').set({ name: 'Half' }).where('id', '=', board).execute();
    throw new Error('stopped halfway');
  });

  const next = copy.change(() => Promise.resolve(put(note())));

  await expect(failing).rejects.toThrow('stopped halfway');
  await next;
  const { name, seq } = await server.database
    .selectFrom('board')
    .select(['name', 'seq'])
    .where('id', '=', board)
    .executeTakeFirstOrThrow();
  expect({ name, seq }).toEqual({ name: 'Test board', seq: 1 });
});

it('with an object the server deletes should keep it for bringing it back', async () => {
  const board = await aylin.createBoard();
  const object = note();
  const copy = await copyOf(board);
  await copy.change(() => Promise.resolve(put(object)));
  await copy.change(() =>
    Promise.resolve({ operations: [{ op: 'delete', object: object.id }], result: null }),
  );

  const results = await copy.submit(accountOf('aylin'), [
    transaction({ op: 'restore', object: object.id }),
  ]);

  expect(results).toMatchObject([{ status: 'accepted', overruled: [] }]);
  expect((await read(board)).objects).toMatchObject([{ id: object.id }]);
});

it('with a rule of a guard should reject what it forbids', async () => {
  const board = await aylin.createBoard();
  const copy = await copyOf(board);
  guard.rule = ({ before }) => (before === undefined ? 'locked_by_round' : null);

  const results = await copy.submit(accountOf('aylin'), [transaction(newNote(randomUUID()))]);

  guard.rule = () => null;
  expect(results).toMatchObject([{ status: 'rejected', reason: 'locked_by_round' }]);
  expect((await read(board)).seq).toBe(0);
});

it.each([
  ['on the instance that saved it', () => Promise.resolve(server)],
  ['on another instance', () => Promise.resolve(other)],
  ['on an instance that has just started', () => startServer({ databaseUrl: server.databaseUrl })],
])(
  'WRK-06 AK3: with a board loaded %s before a change is shown should wait for it',
  async (...[, find]) => {
    const instance = await find();
    const board = await aylin.createBoard();
    const shownAt = new Date(Date.now() + holdMs);
    await (await copyOf(board)).change(() => Promise.resolve(put(note(), shownAt)));

    const { objects } = await read(board, instance);

    const readAt = Date.now();
    if (instance !== server && instance !== other) await instance.close();
    expect(objects).toHaveLength(1);
    expect(readAt).toBeGreaterThanOrEqual(shownAt.getTime());
  },
);

it('WRK-06 AK3: with a card asked for before a change is shown should wait for it', async () => {
  const board = await aylin.createBoard();
  const shownAt = new Date(Date.now() + holdMs);
  await (await copyOf(board)).change(() => Promise.resolve(put(note(), shownAt)));

  // The other instance does not have the board in memory.
  const { objects } = await other.app.get(Documents).preview(board);

  expect(objects).toHaveLength(1);
  expect(Date.now()).toBeGreaterThanOrEqual(shownAt.getTime());
});

it('WRK-06 AK3: with a return before a change is shown should answer when everybody may see it', async () => {
  const board = await aylin.createBoard();
  const { epoch } = await read(board, other);
  const shownAt = new Date(Date.now() + holdMs);
  await (await copyOf(board)).change(() => Promise.resolve(put(note(), shownAt)));

  const answer = await (
    await copyOf(board, other)
  ).read((contents) => contents.catchUp({ epoch, seq: 0 }));

  expect(answer).toMatchObject({ type: 'catch_up', objects: [{ createdSeq: 1 }] });
  expect(Date.now()).toBeGreaterThanOrEqual(shownAt.getTime());
});

it('WRK-06 AK3: with the last person leaving before a change is shown should store no snapshot of it', async () => {
  const board = await aylin.createBoard();
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const shownAt = new Date(Date.now() + holdMs);
  await copy.change(() => Promise.resolve(put(note(), shownAt)));

  leave();
  await copy.saveSnapshot();

  const { objects } = await other.app.get(Documents).preview(board);
  const snapshots = await server.database
    .selectFrom('board_snapshot')
    .select('seq')
    .where('board_id', '=', board)
    .execute();
  expect(snapshots).toEqual([]);
  expect(objects).toHaveLength(1);
  expect(Date.now()).toBeGreaterThanOrEqual(shownAt.getTime());
});

it('WRK-06 AK3: with an object held back should let nobody change it, on no instance', async () => {
  const board = await aylin.createBoard();
  const object = note();
  const copies = await Promise.all([copyOf(board), copyOf(board, other)]);
  await copies[0].change(() => Promise.resolve(put(object, new Date(Date.now() + 5_000))));

  const results = await Promise.all(
    copies.map((copy) =>
      copy.submit(accountOf('aylin'), [
        transaction({ op: 'delete', object: object.id }, { op: 'restore', object: object.id }),
      ]),
    ),
  );

  expect(results.flat()).toMatchObject([
    { status: 'rejected', reason: 'locked_by_round' },
    { status: 'rejected', reason: 'locked_by_round' },
  ]);
});

it('WRK-06 AK3: with a frame deleted around an object held back should reject the deletion', async () => {
  const board = await aylin.createBoard();
  const frame = randomUUID();
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  const copy = await copyOf(board);
  await copy.submit(accountOf('aylin'), [
    transaction({ op: 'create', object: frame, kind: 'frame', props }),
  ]);
  const object = note(randomUUID(), 0, frame);
  await copy.change(() => Promise.resolve(put(object, new Date(Date.now() + 5_000))));

  const results = await copy.submit(accountOf('aylin'), [
    transaction({ op: 'delete', object: frame }),
  ]);

  expect(results).toMatchObject([{ status: 'rejected', reason: 'locked_by_round' }]);
});

it('with known ids should tell which of them still exist without waiting', async () => {
  const board = await aylin.createBoard();
  const [kept, gone] = [note(), note()];
  const documents = other.app.get(Documents);
  await documents.change(board, () => Promise.resolve(put(kept)));
  const shownAt = new Date(Date.now() + 5_000);
  await documents.change(board, () => Promise.resolve(put(note(), shownAt)));

  const existing = await documents.existing(board, [kept.id, gone.id]);

  expect([...existing]).toEqual([kept.id]);
  expect(Date.now()).toBeLessThan(shownAt.getTime());
});
