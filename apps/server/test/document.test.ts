import { randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { gunzipSync } from 'node:zlib';
import {
  boardDocumentSchema,
  boardPreviewSchema,
  changeNoteFormat,
  emptyTextField,
  kinds,
  plainText,
  type BoardDocument,
  type BoardObject,
  type Id,
  type Transaction,
  type TransactionResult,
} from '@zukumi/model';
import { openTextDoc } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import {
  newNote,
  newText,
  textChange,
  textOf,
  transaction,
  typeScattered,
} from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

const secret = 'Confidential draft';
let server: TestServer;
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

async function write(
  board: Id,
  transactions: Transaction[],
  { person = 'aylin', instance = server }: { person?: Person; instance?: TestServer } = {},
): Promise<TransactionResult[]> {
  const { copy } = await instance.app.get(Documents).follow(board, () => undefined);
  return copy.submit(accountOf(person), transactions);
}

function read(board: Id, instance = server): Promise<BoardDocument> {
  return instance.app.get(Documents).open(board);
}

function find(document: BoardDocument, id: Id): BoardObject | undefined {
  return document.objects.find((object) => object.id === id);
}

async function boardWithNote(): Promise<{ board: Id; note: Id }> {
  const board = await aylin.createBoard();
  const note = randomUUID();
  await write(board, [transaction(newNote(note))]);
  return { board, note };
}

it('ZUS-01 AK2: with changes to different properties on two instances should keep both', async () => {
  const { board, note } = await boardWithNote();

  await Promise.all([
    write(board, [transaction({ op: 'set', object: note, props: { x: 70 } })]),
    write(board, [transaction({ op: 'set', object: note, props: { color: 'mint' } })], {
      instance: other,
    }),
  ]);

  const [here, there] = await Promise.all([read(board), read(board, other)]);
  expect(find(here, note)?.props).toMatchObject({ x: 70, color: 'mint' });
  expect(there).toEqual(here);
});

it('ZUS-01 AK3: with changes to the same property should end with the last one everywhere', async () => {
  const { board, note } = await boardWithNote();

  const results = await Promise.all(
    [server, other].map((instance, index) =>
      write(board, [transaction({ op: 'set', object: note, props: { x: index + 1 } })], {
        instance,
      }),
    ),
  );

  const numbers = results.flat().map((result) => (result.status === 'accepted' ? result.seq : 0));
  const last = numbers.indexOf(Math.max(...numbers)) + 1;
  const [here, there] = await Promise.all([read(board), read(board, other)]);
  expect(find(here, note)?.props.x).toBe(last);
  expect(there).toEqual(here);
});

it('with many writers on two instances should number the entries without gaps', async () => {
  const board = await aylin.createBoard();

  await Promise.all(
    Array.from({ length: 60 }, (_, index) =>
      write(board, [transaction(newNote(randomUUID()))], {
        instance: index % 2 === 0 ? server : other,
      }),
    ),
  );

  const { seq, objects } = await read(board);
  const rows = await server.database
    .selectFrom('board_entry')
    .select('seq')
    .where('board_id', '=', board)
    .orderBy('seq')
    .execute();
  expect(seq).toBe(60);
  expect(objects).toHaveLength(60);
  expect(rows.map((row) => row.seq)).toEqual(Array.from({ length: 60 }, (_, index) => index + 1));
});

it('ZUS-05 AK1: with one invalid transaction among five should save the other four', async () => {
  const board = await aylin.createBoard();
  const notes = Array.from({ length: 5 }, () => randomUUID());
  const transactions = notes.map((note, index) =>
    transaction(newNote(note, index === 2 ? { scale: 99 } : {})),
  );

  const results = await write(board, transactions);

  const document = await read(board);
  expect(results.map(({ status }) => status)).toEqual([
    'accepted',
    'accepted',
    'rejected',
    'accepted',
    'accepted',
  ]);
  expect(results[2]).toMatchObject({ reason: 'invalid', object: notes[2] });
  expect(notes.map((note) => find(document, note) !== undefined)).toEqual([
    true,
    true,
    false,
    true,
    true,
  ]);
});

it('ZUS-05 AK1: with a damaged stroke of one person should save what others write with it', async () => {
  const { board, note } = await boardWithNote();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const props = { ...kinds.stroke.defaults(), x: 0, y: 0, order: 'V00000', points: '!' };
  const damaged = { op: 'create', object: randomUUID(), kind: 'stroke', props } as const;

  // The first one is written at once, the others wait for it and then go together.
  const results = await Promise.all([
    copy.submit(accountOf('jonas'), [transaction(newNote(randomUUID()))]),
    copy.submit(accountOf('aylin'), [transaction(damaged)]),
    copy.submit(accountOf('jonas'), [transaction({ op: 'set', object: note, props: { x: 5 } })]),
  ]);

  expect(results.flat()).toMatchObject([
    { status: 'accepted' },
    { status: 'rejected', reason: 'invalid', object: damaged.object },
    { status: 'accepted' },
  ]);
  expect(find(await read(board), note)?.props.x).toBe(5);
});

it('ZUS-05 AK1: with content the database refuses should lose nothing else of the same batch', async () => {
  const { board, note } = await boardWithNote();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await sql`
    alter table board_entry
    add constraint refusal check (operations::text not like '%refused by the database%')
  `.execute(server.database);
  const refused = transaction(newText(note, 'refused by the database'));
  const own = [
    transaction({ op: 'set', object: note, props: { x: 1 } }),
    refused,
    transaction({ op: 'set', object: note, props: { x: 2 }, ifUnchangedSince: { x: 1 } }),
  ];
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const submit = (person: Person, transactions: Transaction[]) =>
    copy.submit(accountOf(person), transactions);

  // The first one is written at once, the others wait for it and then go together.
  const results = await Promise.all([
    submit('jonas', [transaction(newNote(randomUUID()))]),
    submit('jonas', [transaction(newNote(randomUUID()))]),
    submit('aylin', own),
    submit('jonas', [transaction(newNote(randomUUID()))]),
  ]);

  await sql`alter table board_entry drop constraint refusal`.execute(server.database);
  const [document, elsewhere] = await Promise.all([read(board), read(board, other)]);
  expect(results.flat()).toMatchObject([
    { status: 'accepted', seq: 2 },
    { status: 'accepted', seq: 3 },
    { status: 'accepted', seq: 4 },
    { status: 'rejected', reason: 'invalid', transaction: refused.id },
    { status: 'accepted', seq: 5, overruled: [] },
    { status: 'accepted', seq: 6 },
  ]);
  expect(find(document, note)?.props.x).toBe(2);
  expect(document.objects).toHaveLength(4);
  expect(elsewhere).toEqual(document);
});

it('ZFL-13 AK2: with a repeated transaction should name the same previous change everywhere', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })]);
  const change = transaction({ op: 'set', object: note, props: { y: 1 } });
  const first = await write(board, [change]);
  await write(board, [transaction({ op: 'set', object: note, props: { x: 2 } })]);
  const restarted = await startServer({ databaseUrl: server.databaseUrl });

  const repeated = await Promise.all(
    [server, other, restarted].map((instance) => write(board, [change], { instance })),
  );

  await restarted.close();
  expect(first).toMatchObject([{ status: 'accepted', seq: 3, previous: { [note]: 2 } }]);
  expect(repeated).toEqual([first, first, first]);
});

it('B8: with much work in a single message should save it in steps, so that others get their turn', async () => {
  const { board, note } = await boardWithNote();
  const doc = openTextDoc(emptyTextField(note));
  await write(board, [textChange(note, typeScattered(doc, 3_000))]);
  const changes = Array.from({ length: 40 }, () => textChange(note, typeScattered(doc, 1)));
  const steps: number[] = [];
  const { copy } = await server.app
    .get(Documents)
    .follow(board, (entries) => steps.push(entries.length));

  const results = await copy.submit(accountOf('aylin'), changes);

  const object = find(await read(board, other), note);
  expect(results.map(({ status }) => status)).toEqual(changes.map(() => 'accepted'));
  expect(steps.length).toBeGreaterThan(1);
  expect(steps.reduce((sum, step) => sum + step, 0)).toBe(40);
  expect(plainText(textOf(object).content)).toHaveLength(3_040);
});

it('ZUS-04 AK3: with a repeated transaction should answer the same and apply it once', async () => {
  const { board, note } = await boardWithNote();
  const move = transaction(
    { op: 'set', object: note, props: { x: 5 }, ifUnchangedSince: { x: 0 } },
    { op: 'set', object: note, props: { y: 5 } },
  );
  const first = await write(board, [move]);
  await write(board, [transaction({ op: 'set', object: note, props: { y: 9 } })]);

  const repeated = await write(board, [move], { instance: other });

  const { seq, objects } = await read(board);
  expect(repeated).toEqual(first);
  expect(first[0]).toMatchObject({ overruled: [{ object: note, props: ['x'] }] });
  expect(objects[0]?.props).toMatchObject({ x: 0, y: 9 });
  expect(seq).toBe(3);
});

it('ZUS-04 AK3: with the same transaction twice in one message should apply it once', async () => {
  const board = await aylin.createBoard();
  const create = transaction(newNote(randomUUID()));

  const results = await write(board, [create, create]);

  expect(results[1]).toEqual(results[0]);
  expect((await read(board)).seq).toBe(1);
});

it('ZUS-04 AK4: with a condition should not overwrite a newer value of others', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction({ op: 'set', object: note, props: { x: 15 } })]);

  const results = await write(board, [
    transaction({
      op: 'set',
      object: note,
      props: { x: 1, y: 2 },
      ifUnchangedSince: { x: 1, y: 1 },
    }),
    transaction({ op: 'set', object: note, props: { x: 2 }, ifUnchangedSince: { x: 1 } }),
  ]);

  expect(results).toMatchObject([
    { status: 'accepted', overruled: [{ object: note, props: ['x'], cause: 'changed' }] },
    { status: 'accepted', overruled: [{ object: note, props: ['x'], cause: 'changed' }] },
  ]);
  expect(find(await read(board), note)?.props).toMatchObject({ x: 15, y: 2 });
});

it('OBJ-02 AK2: with an emptied text written in again should keep it from being tidied away', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, 'Salad'))]);
  const written = textOf(find(await read(board), note));
  await write(board, [transaction(newText(note, '', written))]);
  const emptied = textOf(find(await read(board, other), note));
  await write(board, [transaction(newText(note, 'Bread', emptied))], { instance: other });

  const results = await write(board, [
    transaction({ op: 'delete', object: note, onlyIfBlank: true }),
  ]);

  const [here, there] = await Promise.all([read(board), read(board, other)]);
  expect(results).toMatchObject([
    { status: 'accepted', overruled: [{ object: note, cause: 'changed' }] },
  ]);
  expect(plainText(textOf(find(here, note)).content)).toBe('Bread');
  expect(there).toEqual(here);
});

it('ZUG-10 AK3: with the right withdrawn should refuse to write from that moment on', async () => {
  const { board } = await boardWithNote();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await write(board, [transaction(newNote(randomUUID()))], { person: 'jonas' });
  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);

  const results = await Promise.all(
    [server, other].map((instance) =>
      write(board, [transaction(newNote(randomUUID()))], { person: 'jonas', instance }),
    ),
  );

  expect(results.flat()).toMatchObject([
    { status: 'rejected', reason: 'forbidden' },
    { status: 'rejected', reason: 'forbidden' },
  ]);
});

it('NOT-07 AK2: with a new note should note the person who created it', async () => {
  const { board, note } = await boardWithNote();
  await aylin.share(board, accountOf('jonas'), 'edit');

  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })], {
    person: 'jonas',
  });

  expect(find(await read(board), note)?.props).toMatchObject({ author: accountOf('aylin') });
});

it.each([
  ['creating a note', () => newNote(randomUUID(), { author: accountOf('mira') } as object)],
  [
    'changing a note',
    (note: Id) => ({ op: 'set', object: note, props: { author: accountOf('mira') } }) as const,
  ],
])('NOT-07 AK2: with another author given when %s should refuse it', async (_case, operation) => {
  const { board, note } = await boardWithNote();

  const results = await write(board, [transaction(operation(note))]);

  expect(results).toMatchObject([{ status: 'rejected', reason: 'invalid' }]);
});

it.each([{ width: 300 }, { height: 300 }, { width: 200, height: 200 }])(
  'NOT-02 AK2: with the size %o set directly should refuse the change',
  async (props) => {
    const { board, note } = await boardWithNote();

    const results = await write(board, [transaction({ op: 'set', object: note, props })]);

    expect(results).toMatchObject([{ status: 'rejected', reason: 'invalid', object: note }]);
  },
);

it('NOT-02 AK3: with the size given for a new note should refuse it as well', async () => {
  const board = await aylin.createBoard();

  const results = await write(board, [
    transaction(newNote(randomUUID(), { width: 300 } as object)),
  ]);

  expect(results).toMatchObject([{ status: 'rejected', reason: 'invalid' }]);
});

it('NOT-02 AK1: with another format should keep scale, text and centre', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, 'Stays'))]);
  const before = find(await read(board), note);
  if (before?.kind !== 'note') throw new Error('The note is missing');

  await write(board, [
    transaction({ op: 'set', object: note, props: { ...changeNoteFormat(before.props, 'wide') } }),
  ]);

  const after = find(await read(board), note);
  expect(after?.props).toMatchObject({ format: 'wide', scale: 1, x: -70, y: 0 });
  expect(plainText(textOf(after).content)).toBe('Stays');
});

it('with a deleted object restored should bring back its text', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, 'Bring the ladder back'))]);
  await write(board, [transaction({ op: 'delete', object: note })]);

  await write(board, [transaction({ op: 'restore', object: note })], { instance: other });

  const object = find(await read(board), note);
  const rows = await server.database
    .selectFrom('deleted_object')
    .select('object_id')
    .where('board_id', '=', board)
    .execute();
  expect(plainText(textOf(object).content)).toBe('Bring the ladder back');
  expect(rows).toEqual([]);
});

it('with objects deleted, restored and deleted in one go should keep the last version', async () => {
  const { board, note } = await boardWithNote();

  await write(board, [
    transaction({ op: 'delete', object: note }),
    transaction({ op: 'restore', object: note }),
    transaction({ op: 'set', object: note, props: { x: 33 } }),
    transaction({ op: 'delete', object: note }),
  ]);

  const rows = await server.database
    .selectFrom('deleted_object')
    .select(['seq', 'object'])
    .where('board_id', '=', board)
    .execute();
  expect((await read(board)).objects).toEqual([]);
  expect(rows).toMatchObject([{ seq: 5, object: { id: note, props: { x: 33 } } }]);
});

it('with an object restored should tell someone who has only seen it deleted', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction({ op: 'delete', object: note })]);
  const { epoch, seq } = await read(board);
  await write(board, [transaction({ op: 'restore', object: note })]);

  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const difference = await copy.read((contents) => contents.catchUp({ epoch, seq }));

  expect(difference).toMatchObject({ objects: [{ id: note, createdSeq: 1 }], deleted: [] });
});

it('with the id of a deleted object should not create another one', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction({ op: 'delete', object: note })]);

  const results = await write(board, [transaction(newNote(note))], { instance: other });

  expect(results).toMatchObject([{ status: 'rejected', reason: 'id_taken', object: note }]);
});

it('with a text over the limit should refuse only this change', async () => {
  const { board, note } = await boardWithNote();

  const results = await write(board, [
    transaction(newText(note, 'a'.repeat(12_001))),
    transaction({ op: 'set', object: note, props: { x: 1 } }),
  ]);

  expect(results).toMatchObject([
    { status: 'rejected', reason: 'limit_reached', object: note, field: 'text' },
    { status: 'accepted' },
  ]);
});

it('with a restarted instance should show the same document', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, 'Before the restart'))]);
  const before = await read(board);
  const restarted = await startServer({ databaseUrl: server.databaseUrl });

  const after = await read(board, restarted);

  await restarted.close();
  expect(after).toEqual(before);
});

it('with a snapshot and later entries should show the same document', async () => {
  const { board, note } = await boardWithNote();
  const own = await startServer({ databaseUrl: server.databaseUrl });
  await write(board, [transaction(newText(note, 'In the snapshot'))], { instance: own });
  await own.close();
  await write(board, [transaction({ op: 'set', object: note, props: { x: 8 } })]);
  const restarted = await startServer({ databaseUrl: server.databaseUrl });

  const document = await read(board, restarted);

  const snapshot = await server.database
    .selectFrom('board_snapshot')
    .select('seq')
    .where('board_id', '=', board)
    .executeTakeFirst();
  await restarted.close();
  expect(snapshot?.seq).toBe(2);
  expect(document).toEqual(await read(board));
});

it.each([
  ['an entry', "update board_entry set operations = operations #- '{0,object,props,rotation}'"],
  ['a snapshot', "update board_snapshot set objects = objects #- '{0,props,rotation}'"],
])('with %s from before a property existed should complete the object', async (place, removal) => {
  const { board, note } = await boardWithNote();
  if (place === 'a snapshot') {
    const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
    await copy.saveSnapshot();
    leave();
  }
  await sql`${sql.raw(removal)} where board_id = ${board}::uuid`.execute(server.database);

  const document = await read(board, other);

  expect(find(document, note)?.props).toMatchObject({ rotation: 0, color: 'straw' });
});

it('OBJ-14 AK12: with a conversion from before shapes named anybody should name the person again', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [
    transaction({ op: 'set', object: note, props: { assignee: accountOf('aylin') } }),
    transaction({ op: 'convert', object: note, kind: 'shape' }),
  ]);
  // As it was saved then: the shape did not know the property and kept it for later.
  await sql`
    update board_entry set operations = jsonb_set(
      operations #- '{0,props,assignee}',
      '{0,retained,assignee}',
      operations #> '{0,props,assignee}'
    )
    where board_id = ${board}::uuid and operations #>> '{0,op}' = 'convert'
  `.execute(server.database);

  const document = await read(board, other);

  expect(find(document, note)).toMatchObject({
    kind: 'shape',
    props: { assignee: accountOf('aylin') },
  });
});

it('with the document should answer compressed and with its stand as tag', async () => {
  const { board, note } = await boardWithNote();

  const { headers, body } = await rawDocument(board, { 'accept-encoding': 'gzip' });

  const document = boardDocumentSchema.parse(JSON.parse(gunzipSync(body).toString()));
  expect(headers).toMatchObject({
    'content-encoding': 'gzip',
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'accept-encoding',
    etag: `"${document.epoch}-1"`,
  });
  expect(document.objects.map(({ id }) => id)).toEqual([note]);
});

it('with a client that accepts no compression should answer uncompressed', async () => {
  const { board } = await boardWithNote();

  const { headers, body } = await rawDocument(board, { 'accept-encoding': 'identity' });

  expect(headers['content-encoding']).toBeUndefined();
  expect(boardDocumentSchema.parse(JSON.parse(body.toString())).seq).toBe(1);
});

it('with the current document known should answer without content', async () => {
  const { board } = await boardWithNote();
  const { headers } = await rawDocument(board, {});

  const answer = await rawDocument(board, { 'if-none-match': headers.etag ?? '' });

  expect(answer.status).toBe(304);
  expect(answer.body).toHaveLength(0);
});

it('with an outdated document known should answer with the new one', async () => {
  const { board, note } = await boardWithNote();
  const { headers } = await rawDocument(board, {});
  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })]);

  const { status } = await rawDocument(board, { 'if-none-match': headers.etag ?? '' });

  expect(status).toBe(200);
});

it('BRD-01 AK2: with many objects should preview at most 200, without author and text state', async () => {
  const board = await aylin.createBoard();
  await write(board, [transaction(...Array.from({ length: 250 }, () => newNote(randomUUID())))]);

  const { objects } = await aylin.get(`/api/boards/${board}/preview`, boardPreviewSchema);

  expect(objects).toHaveLength(200);
  expect(objects.every((object) => 'author' in object.props && object.props.author === null)).toBe(
    true,
  );
  expect(objects.every((object) => textOf(object).state === '')).toBe(true);
});

it('BRD-01 AK2: with a board nobody has open should preview it without keeping it', async () => {
  const { board, note } = await boardWithNote();

  const { objects } = await (
    await other.signIn('aylin')
  ).get(`/api/boards/${board}/preview`, boardPreviewSchema);

  expect(objects.map(({ id }) => id)).toEqual([note]);
});

it('BRD-01 AK5: with the current preview known should answer without reading the board', async () => {
  const { board } = await boardWithNote();
  const path = `/api/boards/${board}/preview`;
  const { headers } = await aylin.request('GET', path);
  const known = { headers: { 'if-none-match': headers.get('etag') ?? '' } };

  const same = await aylin.request('GET', path, known);
  await write(board, [transaction(newNote(randomUUID()))]);
  const changed = await aylin.request('GET', path, known);

  expect(same.status).toBe(304);
  expect(changed.status).toBe(200);
});

it('B17: with text written and deleted should find it in no answer', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, secret))]);
  const written = textOf(find(await read(board), note));
  await write(board, [transaction(newText(note, 'Final', written))]);

  const answers = await Promise.all([
    aylin.request('GET', `/api/boards/${board}/document`),
    aylin.request('GET', `/api/boards/${board}/preview`),
  ]);

  expect(containsText(written, secret)).toBe(true);
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(answers.some(({ body }) => containsText(body, 'Final'))).toBe(true);
  expect(answers.some(({ body }) => containsText(body, secret))).toBe(false);
});

it('SVE-04 AK3: with a note deleted should send nothing of it to whoever opens the board', async () => {
  const { board, note } = await boardWithNote();
  const kept = randomUUID();
  await write(board, [
    transaction(newText(note, secret), newNote(kept)),
    transaction({ op: 'delete', object: note }),
  ]);

  const connection = await LiveConnection.join(aylin, board);

  const { body } = await aylin.request('GET', `/api/boards/${board}/document`);
  connection.socket.terminate();
  const loaded = [body, connection.messages];
  expect(boardDocumentSchema.parse(body).objects.map(({ id }) => id)).toEqual([kept]);
  expect(containsText(loaded, secret)).toBe(false);
  expect(containsText(loaded, note)).toBe(false);
});

it('B17: with a restart after deleting text should find it neither in answers nor in the snapshot', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, secret))]);
  const written = textOf(find(await read(board), note));
  await write(board, [transaction(newText(note, 'Final', written))]);
  const restarted = await startServer({ databaseUrl: server.databaseUrl });

  const document = await read(board, restarted);
  const catchUp = await catchUpFrom(restarted, board);

  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })], {
    instance: restarted,
  });
  await restarted.close();
  const snapshot = await server.database
    .selectFrom('board_snapshot')
    .selectAll()
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  expect(containsText(document, 'Final')).toBe(true);
  expect(containsText(catchUp, 'Final')).toBe(true);
  expect(containsText(snapshot, 'Final')).toBe(true);
  expect(containsText([document, catchUp, snapshot], secret)).toBe(false);
});

async function catchUpFrom(instance: TestServer, board: Id): Promise<unknown> {
  const { epoch } = await read(board, instance);
  const followed = await instance.app.get(Documents).follow(board, () => undefined);
  followed.leave();
  return followed.copy.read((contents) => contents.catchUp({ epoch, seq: 0 }));
}

/** Looks into every string, also into those that carry bytes. */
function containsText(value: unknown, text: string): boolean {
  if (typeof value === 'string') {
    return value.includes(text) || Buffer.from(value, 'base64').includes(text);
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).some((part) => containsText(part, text))
  );
}

interface RawAnswer {
  readonly status: number | undefined;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: Buffer;
}

/** Without the automatic decompression of `fetch`. */
function rawDocument(board: Id, headers: Record<string, string>): Promise<RawAnswer> {
  return new Promise((resolve, reject) => {
    request(
      new URL(`/api/boards/${board}/document`, server.url),
      { headers: { cookie: aylin.cookie, ...headers } },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          resolve({
            status: response.statusCode,
            headers: response.headers as RawAnswer['headers'],
            body: Buffer.concat(chunks),
          });
        });
      },
    )
      .on('error', reject)
      .end();
  });
}
