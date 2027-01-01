import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  orderBetween,
  transactionSchema,
  type BoardObject,
  type Id,
  type ObjectKind,
  type Operation,
  type Transaction,
  type SentTransaction,
} from '@zukumi/model';
import { meSchema } from '@zukumi/model/service';
import { textUpdateFrom } from '@zukumi/model/text';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, richText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { pictures } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
/** Another instance with the same database. */
let other: TestServer;
let aylin: Client;

beforeAll(async () => {
  server = await startServer();
  other = await startServer({ databaseUrl: server.databaseUrl });
  aylin = await server.signIn('aylin');
});

afterAll(async () => {
  await Promise.all([server.close(), other.close()]);
});

/** Writes one after the other and returns why something was refused. */
async function write(board: Id, instance: TestServer, ...transactions: SentTransaction[]) {
  const { copy, leave } = await instance.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), transactions);
  leave();
  return results.map((result) => (result.status === 'rejected' ? result.reason : result.status));
}

async function read(board: Id, instance: TestServer, id: Id): Promise<BoardObject | undefined> {
  const { objects } = await instance.app.get(Documents).open(board);
  return objects.find((object) => object.id === id);
}

/** Checked by the server only, so that a test may also name something wrong. */
function create(
  kind: ObjectKind,
  props: Record<string, unknown> = {},
  object: Id = randomUUID(),
): SentTransaction {
  const place = { x: 0, y: 0, order: orderBetween(null, null) };
  const all = { ...kinds[kind].defaults(), ...place, ...props };
  const operations = [{ op: 'create', object, kind, props: all }];
  return transactionSchema.parse({ id: randomUUID(), operations });
}

async function upload(board: Id): Promise<Id> {
  const id = randomUUID();
  const response = await fetch(`${server.url}/api/boards/${board}/media/${id}`, {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': 'image/png' },
    body: new Uint8Array(pictures.png),
  });
  await response.arrayBuffer();
  if (response.status !== 201) throw new Error(`Uploading failed: ${String(response.status)}`);
  return id;
}

// Pictures

it('OBJ-07 AK5: with a picture of the board should let an object show it', async () => {
  const board = await aylin.createBoard();
  const media = await upload(board);

  const results = await write(board, server, create('image', { media }));

  expect(results).toEqual(['accepted']);
});

it.each([
  ['a picture of another board', async () => upload(await aylin.createBoard())],
  ['a picture nobody has uploaded', () => Promise.resolve(randomUUID())],
] as const)('B16: with %s should refuse the object', async (...[, pictureOf]) => {
  const board = await aylin.createBoard();
  const media = await pictureOf();

  const results = await write(board, server, create('image', { media }));

  expect(results).toEqual(['invalid']);
});

it('B16: with a picture exchanged for one of another board should refuse the change', async () => {
  const [board, elsewhere] = [await aylin.createBoard(), await aylin.createBoard()];
  const [own, foreign] = [await upload(board), await upload(elsewhere)];
  const image = randomUUID();
  await write(board, server, create('image', { media: own }, image));

  const change = transaction({ op: 'set', object: image, props: { media: foreign } });
  const results = await write(board, server, change);

  expect(results).toEqual(['invalid']);
});

it('with something that is no id as picture should refuse only this change', async () => {
  const board = await aylin.createBoard();

  const results = await write(
    board,
    server,
    create('image', { media: 'no id' }),
    transaction(newNote(randomUUID())),
  );

  expect(results).toEqual(['invalid', 'accepted']);
});

// People

const naming = [
  ['card', 'assignee'],
  ['shape', 'assignee'],
  ['person_figure', 'person'],
] as const;

it.each(naming)(
  'OBJ-09, WRK-09 AK1: with people who have access should let a %s name them as %s',
  async (kind, property) => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('emil'), 'view');
    const guest = await joinedGuest(server.url, (await createLink(aylin, board)).token);
    const { person } = await guest.get('/api/me', meSchema);

    const results = await write(
      board,
      server,
      ...[accountOf('emil'), accountOf('aylin'), person.id].map((id) =>
        create(kind, { [property]: id }),
      ),
    );

    expect(results).toEqual(['accepted', 'accepted', 'accepted']);
  },
);

const inCharge = naming.filter(([kind]) => kind !== 'person_figure');

it.each(
  inCharge.flatMap(([kind, property]) => [
    [kind, property, 'somebody without access', accountOf('emil')] as const,
    [kind, property, 'nobody at all', randomUUID()] as const,
  ]),
)('OBJ-09 AK1: with a %s and as its %s %s should refuse it', async (...[kind, property, , id]) => {
  const board = await aylin.createBoard();

  const results = await write(board, server, create(kind, { [property]: id }));

  expect(results).toEqual(['invalid']);
});

it.each([
  ['somebody without access', accountOf('emil')],
  ['nobody at all', randomUUID()],
])('WRK-09 AK5: with a figure of %s should leave it out', async (_who, person) => {
  const board = await aylin.createBoard();
  const figure = randomUUID();

  await write(board, server, create('person_figure', { person }, figure));

  expect(await read(board, server, figure)).toBeUndefined();
});

// Texts of removed entries

it('ZFL-13 AK1: with a removed row brought back on another instance should bring its texts', async () => {
  const board = await aylin.createBoard();
  const [table, row, column] = [randomUUID(), randomUUID(), randomUUID()];
  const cell = `cell/${row}/${column}`;
  const height = { rank: 'V00000', height: 48 };
  const empty = emptyTextField(table);
  const set = (props: Record<string, unknown>): Transaction =>
    transaction({ op: 'set', object: table, props });
  const typed: Operation = {
    op: 'text',
    object: table,
    field: cell,
    generation: empty.generation,
    update: textUpdateFrom(richText('Kasse'), empty),
  };
  const columns = { [`columns/${column}`]: { rank: 'V00000', width: 160 } };
  await write(
    board,
    server,
    create('table', { ...columns, [`rows/${row}`]: height }, table),
    transaction(typed),
    set({ [`rows/${row}`]: null }),
  );
  const without = await read(board, server, table);

  const results = await write(board, other, set({ [`rows/${row}`]: height }));

  const back = await read(board, server, table);
  expect(results).toEqual(['accepted']);
  expect(without?.texts[cell]).toBeUndefined();
  expect(back?.texts[cell]?.content).toEqual(richText('Kasse'));
});

// Limit of the organization

it('VWC-06 AK1: with the board full should refuse new objects but let others change and go', async () => {
  const board = await aylin.createBoard();
  const note = randomUUID();
  await write(board, server, transaction(newNote(note)));
  await server.database.updateTable('organization').set({ board_objects: 1 }).execute();

  const results = await write(
    board,
    server,
    transaction(newNote(randomUUID())),
    transaction({ op: 'set', object: note, props: { x: 10 } }),
    transaction({ op: 'delete', object: note }),
    transaction(newNote(randomUUID())),
  );

  await server.database.updateTable('organization').set({ board_objects: 20_000 }).execute();
  expect(results).toEqual(['limit_reached', 'accepted', 'accepted', 'accepted']);
});
