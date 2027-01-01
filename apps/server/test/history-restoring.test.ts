import { randomUUID } from 'node:crypto';
import { emptyTextField, kinds, type Id, type Operation } from '@zukumi/model';
import { restoredVersionSchema, type RoundSettings } from '@zukumi/model/service';
import { textUpdateFrom } from '@zukumi/model/text';
import { expect, it, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { insertRound } from '../src/rounds/round-store.ts';
import { Browser } from './support/browser.ts';
import { newNote, newText, richText, textOf, transaction } from './support/changes.ts';
import { idIn } from './support/client.ts';
import {
  advance,
  aylin,
  copyOfVersion,
  jonas,
  keep,
  minuteMs,
  newFrame,
  prepareTests,
  restore,
  server,
  sharedBoard,
  textsOf,
  textsOn,
  versionsOf,
  work,
  write,
} from './history-setup.ts';

prepareTests();

const area = { x: 0, y: 0, width: 1_200, height: 800 };

const wholeView: RoundSettings = {
  center: { x: 600, y: 400 },
  area: { type: 'view', rect: area },
  durationMs: null,
  names: 'shown',
  others: 'sheets',
  look: null,
};

it('SVE-03 AK2: with a version brought back should contain exactly what the board was', async () => {
  const board = await sharedBoard();
  const [kept, gone] = [await write(board, 'Kept'), await write(board, 'Gone')];
  const { id } = await keep(board);
  await work(board, { op: 'delete', object: gone }, { op: 'set', object: kept, props: { x: 70 } });
  await write(board, 'New');

  const { status } = await restore(aylin, board, id);

  expect(status).toBe(200);
  expect(await textsOn(board)).toEqual(['Gone', 'Kept']);
  const { objects } = await server.app.get(Documents).open(board);
  expect(objects.find((object) => object.id === kept)?.props.x).toBe(0);
});

const setProps = (object: Id, props: Record<string, unknown>): Operation => ({
  op: 'set',
  object,
  props,
});

it.each<[string, (note: Id) => Operation[], (note: Id) => Operation[]]>([
  [
    'move a protected object',
    (note) => [newNote(note), setProps(note, { protected: true })],
    (note) => [setProps(note, { x: 70 })],
  ],
  [
    'bring a protected object back',
    (note) => [newNote(note), setProps(note, { protected: true })],
    (note) => [{ op: 'delete', object: note }],
  ],
  [
    'protect an object again',
    (note) => [newNote(note), setProps(note, { protected: true })],
    (note) => [setProps(note, { protected: false })],
  ],
  [
    'release a protected object',
    (note) => [newNote(note)],
    (note) => [setProps(note, { protected: true })],
  ],
  [
    'delete a protected object',
    () => [newNote(randomUUID())],
    (note) => [newNote(note), setProps(note, { protected: true })],
  ],
])(
  'ZFL-09 AK2: with a version that would %s should only let people with full access restore it',
  async (_case, before, since) => {
    const board = await sharedBoard('edit');
    const note = randomUUID();
    await work(board, ...before(note));
    const { id } = await keep(board);
    await work(board, ...since(note));
    const objects = async () => (await server.app.get(Documents).open(board)).objects;
    const [now, versions] = [await objects(), await versionsOf(board)];

    const refused = await restore(jonas, board, id);

    expect(refused).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect(await objects()).toEqual(now);
    expect(await versionsOf(board)).toEqual(versions);
    expect((await restore(aylin, board, id)).status).toBe(200);
  },
);

it('ZFL-09 AK2: with a protected object that stays as it is should let people who may edit restore a version', async () => {
  const board = await sharedBoard('edit');
  const [kept, moved] = [randomUUID(), randomUUID()];
  await work(board, newNote(kept), setProps(kept, { protected: true }), newNote(moved));
  const { id } = await keep(board);
  await work(board, setProps(moved, { x: 70 }));

  const { status } = await restore(jonas, board, id);

  expect(status).toBe(200);
  const { objects } = await server.app.get(Documents).open(board);
  expect(objects.find((object) => object.id === moved)?.props.x).toBe(0);
});

it('SVE-03 AK2: with a row removed and returned after restoring should not bring back later texts', async () => {
  const board = await sharedBoard();
  const [table, row, column] = [randomUUID(), randomUUID(), randomUUID()];
  const height = { rank: 'V00000', height: 48 };
  const entries = {
    [`columns/${column}`]: { rank: 'V00000', width: 160 },
    [`rows/${row}`]: height,
  };
  const place = { x: 10, y: 300, order: 'V00001' };
  const props = { ...kinds.table.defaults(), ...place, ...entries };
  await work(board, { op: 'create', object: table, kind: 'table', props });
  const { id } = await keep(board);
  const empty = emptyTextField(table);
  await work(board, {
    ...{ op: 'text', object: table, field: `cell/${row}/${column}` },
    ...{ generation: empty.generation, update: textUpdateFrom(richText('Later'), empty) },
  });
  await work(board, setProps(table, { [`rows/${row}`]: null }));
  await restore(aylin, board, id);

  await work(board, setProps(table, { [`rows/${row}`]: null }));
  await work(board, setProps(table, { [`rows/${row}`]: height }));

  const { objects } = await server.app.get(Documents).open(board);
  const found = objects.find((object) => object.id === table);
  expect(found?.props).toMatchObject({ [`rows/${row}`]: height });
  expect(found?.texts).toEqual({});
});

it('SVE-03 AK2: with a version opened as a new board should leave the old one alone', async () => {
  const board = await sharedBoard();
  await write(board, 'Then');
  const { id } = await keep(board);
  await write(board, 'Now');

  const { status, body } = await copyOfVersion(aylin, board, id);

  expect(status).toBe(201);
  expect(await textsOn(idIn({ body }))).toEqual(['Then']);
  expect(await textsOn(board)).toEqual(['Now', 'Then']);
});

it('SVE-03 AK2: with only the right to view should copy the board, but no version', async () => {
  const board = await sharedBoard('view');
  const { id } = await keep(board);

  const { status } = await copyOfVersion(jonas, board, id);

  expect(status).toBe(403);
});

it.each([
  ['comment', 403],
  ['edit', 201],
] as const)(
  'ZUG-11 AK2: with the export limited to editing and the right to %s should answer %i to a copy of the board and of a version',
  async (right, expected) => {
    const board = await sharedBoard(right);
    await write(board, 'Then');
    const { id } = await keep(board);
    await aylin.request('PATCH', `/api/boards/${board}`, {
      headers: { 'if-match': '"1"' },
      body: { exportRight: 'edit' },
    });

    const ofBoard = await jonas.request('POST', `/api/boards/${board}/copies`, {
      headers: { 'idempotency-key': randomUUID() },
      body: { name: 'As it is', withVoteResults: false },
    });
    const ofVersion = await copyOfVersion(jonas, board, id);

    expect([ofBoard.status, ofVersion.status]).toEqual([expected, expected]);
  },
);

it('ZUG-10 AK5: with a reason for an hour should not let the administration open a version as a new board', async () => {
  const created = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: {
      name: 'Plans',
      language: 'en',
      place: { type: 'team', team: idIn(created), project: null },
    },
  });
  const board = idIn({ body });
  await write(board, 'Then');
  const { id } = await keep(board);
  const mira = await server.signIn('mira');
  await mira.request('POST', `/api/boards/${board}/reason`, { body: { reason: 'security' } });
  const shown = await mira.request('GET', `/api/boards/${board}/versions/${id}`);

  const { status } = await copyOfVersion(mira, board, id);

  expect([shown.status, status]).toEqual([200, 403]);
});

it('SVE-03 AK3: with a version brought back should keep what the board was before', async () => {
  const board = await sharedBoard();
  await write(board, 'Old');
  const { id } = await keep(board);
  await write(board, 'New');

  const { body } = await restore(aylin, board, id);

  const { before } = restoredVersionSchema.parse(body);
  expect(await textsOf(board, before ?? '')).toEqual(['New', 'Old']);
  await restore(aylin, board, before ?? '');
  expect(await textsOn(board)).toEqual(['New', 'Old']);
});

it('SVE-03 AK3: with nothing changed since should add neither a version nor an entry', async () => {
  const board = await sharedBoard();
  await write(board, 'Same');
  const { id } = await keep(board);
  const { seq } = await server.app.get(Documents).standOf(board);

  const { body } = await restore(aylin, board, id);

  expect(body).toEqual({ before: null, seq });
  expect((await server.app.get(Documents).standOf(board)).seq).toBe(seq);
  expect(await versionsOf(board)).toHaveLength(1);
});

it('SVE-03 AK3: with two people writing on two instances should lead both to the same board', async () => {
  const board = await sharedBoard();
  const [note, same] = [await write(board, 'Then'), await write(board, 'Same')];
  const { id } = await keep(board);
  const browsers = [await Browser.open(aylin, board), await Browser.open(jonas, board)] as const;
  const field = textOf(browsers[1].objects.find((object) => object.id === note));
  browsers[1].submit(transaction(newText(note, 'Later', field)));
  await expect.poll(() => browsers[1].waiting).toBe(0);
  const outdated = textOf(browsers[1].objects.find((object) => object.id === note));

  await restore(aylin, board, id);
  const late = transaction(newText(note, 'Too late', outdated));
  const stillValid = transaction({ op: 'set', object: same, props: { x: 90 } });
  browsers[1].submit(late);
  browsers[1].submit(stillValid);

  await expect.poll(() => browsers[1].waiting).toBe(0);
  await expect
    .poll(() => JSON.stringify(browsers[0].objects))
    .toBe(JSON.stringify(browsers[1].objects));
  expect(browsers[1].results.get(late.id)).toMatchObject({
    overruled: [{ object: note, field: 'text', cause: 'text_replaced' }],
  });
  expect(browsers[1].results.get(stillValid.id)).toMatchObject({ overruled: [] });
  expect(await textsOn(board)).toEqual(['Same', 'Then']);
  for (const browser of browsers) await browser.cutConnection();
});

it('SVE-03 AK4: with a round going on should neither make nor bring back a version, nor copy', async () => {
  const board = await sharedBoard();
  await write(board, 'Before');
  const { id } = await keep(board);
  await insertRound(server.database, board, {
    ...{ settings: wholeView, place: { rect: area, from: null }, now: new Date() },
  });
  advance(20 * minuteMs);
  await work(board, newFrame(randomUUID()));

  const answers = [
    await aylin.request('POST', `/api/boards/${board}/versions`, { body: { name: 'Now' } }),
    await restore(aylin, board, id),
    await aylin.request('POST', `/api/boards/${board}/copies`, {
      headers: { 'idempotency-key': randomUUID() },
      body: { name: 'Copy', withVoteResults: true },
    }),
  ];

  expect(answers).toMatchObject([
    { status: 409, body: { code: 'round_running' } },
    { status: 409, body: { code: 'round_running' } },
    { status: 409, body: { code: 'round_running' } },
  ]);
  expect(await versionsOf(board)).toHaveLength(1);
});

it('SVE-03 AK3: with somebody writing after a version came back should refuse the way back', async () => {
  const board = await sharedBoard();
  await write(board, 'Old');
  const { id } = await keep(board);
  await write(board, 'New');
  const { before, seq } = restoredVersionSchema.parse((await restore(aylin, board, id)).body);
  await write(board, 'Theirs');

  const { status, body } = await restore(aylin, board, before ?? '', seq);

  expect([status, body]).toMatchObject([412, { code: 'version_mismatch' }]);
  expect(await textsOn(board)).toEqual(['Old', 'Theirs']);
});

it('SVE-03 AK3: with nobody writing after a version came back should take it back', async () => {
  const board = await sharedBoard();
  await write(board, 'Old');
  const { id } = await keep(board);
  await write(board, 'New');
  const { before, seq } = restoredVersionSchema.parse((await restore(aylin, board, id)).body);

  const { status } = await restore(aylin, board, before ?? '', seq);

  expect(status).toBe(200);
  expect(await textsOn(board)).toEqual(['New', 'Old']);
});

it('SVE-03 AK3: with somebody writing while a version is prepared should not overrule it', async () => {
  const board = await sharedBoard();
  await write(board, 'Then');
  const { id } = await keep(board);
  const documents = server.app.get(Documents);
  const read = documents.read.bind(documents);
  vi.spyOn(documents, 'read').mockImplementationOnce(async (of, use) => {
    const known = await read(of, use);
    await write(board, 'Theirs');
    return known;
  });

  const { status } = await restore(aylin, board, id);

  expect(status).toBe(412);
  expect(await textsOn(board)).toEqual(['Theirs', 'Then']);
});
