import { randomUUID } from 'node:crypto';
import { changeNoteFormat, plainText, type Id } from '@zukumi/model';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import { accountOf, startServer } from './support/server.ts';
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

it('NOT-07 AK2: with a new note should note the person who created it', async () => {
  const { board, note } = await boardWithNote();
  await aylin.share(board, accountOf('jonas'), 'edit');

  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })], {
    person: 'jonas',
  });

  expect(find(await read(board), note)?.props).toMatchObject({ author: accountOf('aylin') });
});

it.each([
  [
    'creating a note',
    () => {
      const refused: object = { author: accountOf('mira') };
      return newNote(randomUUID(), refused);
    },
  ],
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
  const refused: object = { width: 300 };

  const results = await write(board, [transaction(newNote(randomUUID(), refused))]);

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

it('ZFL-13 AK2: with an object deleted once more since should not restore it for the first deletion', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction({ op: 'delete', object: note })]);
  const { seq } = await read(board);
  await write(board, [transaction({ op: 'restore', object: note })], { instance: other });
  await write(board, [transaction({ op: 'delete', object: note })], { instance: other });
  const restoreAfter = (ifUnchangedSince: number) =>
    write(board, [transaction({ op: 'restore', object: note, ifUnchangedSince })]);

  const late = await restoreAfter(seq);
  const last = await restoreAfter(seq + 2);

  expect(late).toMatchObject([{ status: 'accepted', overruled: [{ object: note }] }]);
  expect(last).toMatchObject([{ status: 'accepted', overruled: [] }]);
  expect(find(await read(board), note)).toBeDefined();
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
