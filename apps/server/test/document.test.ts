import { randomUUID } from 'node:crypto';
import { emptyTextField, kinds, plainText, type Transaction } from '@zukumi/model';
import { openTextDoc } from '@zukumi/model/text';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import {
  newNote,
  newText,
  textChange,
  textOf,
  transaction,
  typeScattered,
} from './support/changes.ts';
import { accountOf, startServer, type Person } from './support/server.ts';
import {
  aylin,
  boardWithNote,
  find,
  other,
  prepareTests,
  read,
  server,
  write,
} from './document-setup.ts';

prepareTests();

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
  const { copy } = await server.app.get(Documents).follow(board, (entries) => {
    steps.push(entries.length);
  });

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
