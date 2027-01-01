import { randomUUID } from 'node:crypto';
import { cellField, emptyTextField, kinds, type Id, type SentOperation } from '@zukumi/model';
import { boardVersionSchema, restoredVersionSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newNote, newText } from '../test/support/changes.ts';
import { idIn, type Client } from '../test/support/client.ts';
import { LiveConnection } from '../test/support/live.ts';
import {
  ask,
  heardAfterHiding,
  heardEverywhere,
  hide,
  leave,
  newFrame,
  open,
  others,
  owner,
  patience,
  save,
  scene,
  secret,
  settledMs,
  type PreparedFrame,
} from './support/hidden-frames.ts';
import type { Observer } from './support/observer.ts';
import { shapesOf } from './support/shapes.ts';
import { operations, sent, WrittenTable } from './support/tables.ts';
import { tracesOf } from './support/traces.ts';

/** In a row that is removed again before anything is hidden. */
const removedText = 'Zwirbelkranz im Moos';

beforeEach(async () => {
  await open();
});

afterEach(leave);

type Change = (table: WrittenTable) => SentOperation[];

/** All of a kind a table can have: text, size, look, width, and rows that come and go. */
const everyChange: readonly Change[] = [
  (table) => table.format(table.rows[0] ?? ''),
  (table) => table.format(table.rows[1] ?? ''),
  (table) => table.widen(table.columns[0] ?? ''),
  (table) => {
    const added = { height: 48, rank: 'V00009' };
    const field = cellField(table.addedRow, table.columns[0] ?? '');
    return [
      ...table.set({ [`rows/${table.addedRow}`]: added }),
      ...operations(table.write(field, removedText)),
    ];
  },
  (table) => table.set({ [`rows/${table.addedRow}`]: null }),
  (table) => table.set({ [`rows/${table.rows[2] ?? ''}`]: null }),
  (table) => operations({ op: 'delete', object: table.id }),
  (table) => operations({ op: 'restore', object: table.id }),
];
/** Without deleting, because everybody sees where the connector has let go of the table. */
const changesInPlace = everyChange.slice(0, -2);
/** As many, so that the number of the last change on the board is the same. */
const onlyMoved: readonly Change[] = changesInPlace.map(
  (_change, index) => (table) => table.set({ x: 20 + index }),
);

/** With changes of its own, so that the table also stands in what the server knows about this person. */
async function moveAs(observer: Observer, table: WrittenTable): Promise<void> {
  const connection = await LiveConnection.join(observer.client, scene.board);
  const transactions = [sent(table.set({ y: 2_200 }))];
  connection.send({ type: 'transactions', transactions });
  const { results } = await connection.next('results');
  connection.socket.terminate();
  if (results[0]?.status !== 'accepted') throw new Error('The table was not moved');
}

/** A frame with a table, a connector from outside, and a version from before the frame is hidden. */
async function prepareTable(
  table: WrittenTable,
  changes: readonly Change[],
): Promise<PreparedFrame> {
  const frame = randomUUID();
  const place = { x: 10, y: 2_100, order: scene.nextOrder(), parent: frame };
  await save(
    newFrame(frame, place.order),
    ...table.create({ ...place, order: scene.nextOrder() }),
    {
      op: 'create',
      object: randomUUID(),
      kind: 'connector',
      props: {
        ...kinds.connector.defaults(),
        ...{ x: 0, y: 0, order: scene.nextOrder() },
        start: { object: scene.openNote, anchor: null, x: 0, y: 0 },
        end: { object: table.id, anchor: null, x: 0, y: 0 },
      },
    },
  );
  for (const change of changes) await save(...change(table));
  const path = `/api/boards/${scene.board}/versions`;
  const { body } = await scene.owner.request('POST', path, { body: { name: 'With the table' } });
  scene.version = boardVersionSchema.parse(body).id;
  return { frame, notes: [table.id], stand: await scene.stand() };
}

const deletion: Change = (table) => operations({ op: 'delete', object: table.id });

it.each([
  ['a table', everyChange],
  ['a table deleted before', [...everyChange, deletion]],
] as const)(
  'WRK-13 AK2: with %s in a hidden frame should give nobody anything of it on any way',
  async (_state, [first, ...changes]) => {
    const table = new WrittenTable(4, 3, secret);
    const [jonas] = others();
    if (jonas === undefined || first === undefined) throw new Error('Nobody changes the table');
    const prepared = await prepareTable(table, [first]);
    await moveAs(jonas, table);
    for (const change of changes) await save(...change(table));
    const words = [secret, removedText, ...table.ids];
    // Whoever has read nothing before proves nothing by the silence afterwards.
    await vi.waitUntil(
      () => words.every((each) => tracesOf(each, scene.heard).length > 0),
      patience,
    );

    const heard = await heardAfterHiding({ ...prepared, stand: await scene.stand() });

    expect(heard.length).toBeGreaterThan(0);
    expect(words.flatMap((each) => tracesOf(each, heard))).toEqual([]);
  },
);

it('WRK-13 AK2: with a table hidden should answer the same to a small plain and to a large formatted one', async () => {
  const shapes: string[][] = [];
  for (const [table, changes] of [
    [new WrittenTable(1, 1, 'Tent'), onlyMoved],
    [new WrittenTable(12, 5, secret), changesInPlace],
  ] as const) {
    await leave();
    // One reader alone gets everything in the same order.
    await open(['emil']);
    // An open vote reports its progress every few seconds, so by chance one reader would hear it.
    if ((await ask(`votes/${scene.vote}/close`)) >= 300) throw new Error('The vote is still open');
    const heard = await heardAfterHiding(await prepareTable(table, changes));
    shapes.push(shapesOf(heard.filter(({ channel }) => !/^(bus|log)/.test(channel))));
  }

  expect(shapes[0]?.length).toBeGreaterThan(0);
  expect(shapes[1]).toEqual(shapes[0]);
});

/** Gives the version of the board from right before. */
async function restoreAs(client: Client, version: Id): Promise<Id> {
  const path = `/api/boards/${scene.board}/versions/${version}/restore`;
  const { before } = restoredVersionSchema.parse((await client.request('POST', path)).body);
  if (before === null) throw new Error('Restoring has changed nothing');
  return before;
}

async function keepAs(client: Client): Promise<Id> {
  const path = `/api/boards/${scene.board}/versions`;
  const { body } = await client.request('POST', path, { body: { name: 'Meanwhile' } });
  return boardVersionSchema.parse(body).id;
}

/** Every person asks for the versions, what they contain and what the board is now. */
async function readVersions(...versions: readonly Id[]): Promise<void> {
  const board = `/api/boards/${scene.board}`;
  for (const observer of others()) {
    await observer.ask('GET versions', `${board}/versions`);
    for (const version of versions) {
      await observer.ask('GET version', `${board}/versions/${version}`);
    }
    await observer.ask('GET deleted', `${board}/deleted`);
    await observer.ask('GET document', `${board}/document`);
  }
}

/** A copy by the observer, and a template by the owner on a fresh board, because it takes full access. */
async function copiesBy({ client }: Observer): Promise<string[]> {
  const { owner: full } = scene;
  const keyed = (): { headers: Record<string, string> } => ({
    headers: { 'idempotency-key': randomUUID() },
  });
  const read = async (reader: Client, board: Id): Promise<string> =>
    JSON.stringify((await reader.request('GET', `/api/boards/${board}/document`)).body);

  const copy = await client.request('POST', `/api/boards/${scene.board}/copies`, {
    ...keyed(),
    body: { name: 'Copy', withVoteResults: true },
  });
  const template = await full.request('POST', '/api/own-templates', {
    ...keyed(),
    body: { board: scene.board, frame: null, name: 'Party', audience: { type: 'personal' } },
  });
  const fresh = await full.createBoard('Fresh');
  await full.request('POST', `/api/boards/${fresh}/own-templates/${idIn(template)}`, keyed());
  return [await read(client, idIn(copy)), await read(full, fresh)];
}

it('WRK-13 AK2: with a table hidden should take nothing of it into copies and templates of others', async () => {
  const table = new WrittenTable(4, 3, secret);
  const heard = await hide(await prepareTable(table, everyChange));
  const [jonas] = others();
  if (jonas === undefined) throw new Error('Nobody reads along');

  const copies = await copiesBy(jonas);

  // Something visible has come along, so both are really copies.
  expect(copies.map((each) => each.includes('Bring your own chair'))).toEqual([true, true]);
  expect(copies.filter((each) => each.includes('"kind":"table"'))).toEqual([]);
  expect([secret, removedText, ...table.ids].flatMap((each) => tracesOf(each, heard()))).toEqual(
    [],
  );
});

it('with a visible table should leave the texts of its removed rows out of copies and templates', async () => {
  const table = new WrittenTable(4, 3, secret);
  await prepareTable(table, everyChange);
  const [jonas] = others();
  if (jonas === undefined) throw new Error('Nobody reads along');

  const copies = await copiesBy(jonas);

  expect(copies.map((each) => each.includes(secret))).toEqual([true, true]);
  expect(copies.filter((each) => each.includes(removedText))).toEqual([]);
});

/** Every way that names a single object, with an answer that may depend on it. */
async function answersAbout(
  observer: Observer,
  object: Id,
  { rows: [row = ''], columns: [column = ''] }: WrittenTable,
): Promise<string[]> {
  const board = `/api/boards/${scene.board}`;
  const from = observer.heard.length;
  const text = [{ type: 'text', text: 'Agreed' }];
  const anchor = { type: 'object', object };
  await observer.ask('GET info', `${board}/objects/${object}/info`);
  await observer.ask('GET reactions', `${board}/reactions/${object}`);
  await observer.ask('PUT reactions', `${board}/reactions/${object}`, { body: { emoji: 'heart' } });
  await observer.ask('PUT choices', `${board}/votes/${scene.vote}/choices/${object}`, {
    body: { votes: 1 },
  });
  await observer.ask('POST comments', `${board}/comments`, {
    body: { id: randomUUID(), comment: randomUUID(), anchor, body: text },
  });
  await observer.ask('POST reports', `${board}/reports`, { body: { object } });
  await observer.ask('POST show', `${board}/objects/${object}/show`);
  const socket = await observer.connect(await scene.stand());
  for (const operation of [
    { op: 'set', object, props: { x: 5 } },
    { op: 'set', object, props: { fontSize: 20 } },
    ...[`rows/${row}`, `columns/${column}`, `looks/${row}`].flatMap((name) => [
      { op: 'set', object, props: { [name]: null } },
      // As a browser takes a step back.
      { op: 'set', object, props: { [name]: null }, ifUnchangedSince: { [name]: 1 } },
    ]),
    { ...newText(object, 'Guess', emptyTextField(object)), field: cellField(row, column) },
    { op: 'restore', object },
    { op: 'restore', object, ifUnchangedSince: 1 },
    { op: 'delete', object, ifUnchangedSince: 1 },
    { op: 'delete', object },
  ]) {
    const change = sent([operation]);
    socket.send(JSON.stringify({ type: 'transactions', transactions: [change] }));
    await vi.waitUntil(
      () =>
        observer.heard.some((each) => each.channel === 'results' && each.text.includes(change.id)),
      patience,
    );
  }
  return observer.heard
    .slice(from)
    .filter(({ channel }) => channel === 'results' || channel.includes(' '))
    .map(({ channel, text: answer }) => {
      const plain = answer.replaceAll(object, '<object>').replace(/"seq":\d+/g, '"seq":0');
      return `${channel} ${plain.replace(/"transaction":"[^"]+"/g, '')}`;
    });
}

it('WRK-13 AK2: with somebody asking about a hidden table should answer as if it had never been there', async () => {
  const table = new WrittenTable(4, 3, secret);
  await hide(await prepareTable(table, everyChange));

  const answers = await Promise.all(
    others().map(async (observer) => ({
      hidden: await answersAbout(observer, table.id, table),
      unknown: await answersAbout(observer, randomUUID(), table),
    })),
  );

  expect(answers.map(({ hidden }) => hidden)).toEqual(answers.map(({ unknown }) => unknown));
});

it('WRK-13 AK2: with a hidden table selected and written in should tell nobody about it', async () => {
  const table = new WrittenTable(2, 2, secret);
  const prepared = await prepareTable(table, []);
  const heard = await hide(prepared);
  const known = new Map(others().map((each) => [each.name, each.heard.length]));

  owner.send({
    type: 'presence',
    presence: {
      pointer: { x: 7, y: 7 },
      selection: [table.id],
      writing: table.id,
      moving: { objects: [table.id], dx: 5, dy: 5 },
    },
  });

  await Promise.all(others().map((each) => each.hears('presence', known.get(each.name) ?? 0)));
  await Promise.all(others().map((each) => each.connect(prepared.stand)));
  await new Promise((resolve) => {
    setTimeout(resolve, settledMs);
  });
  expect(tracesOf(table.id, heard())).toEqual([]);
});

it('WRK-13 AK2: with a version from before brought back by somebody else while the table is hidden should tell nobody about it', async () => {
  const table = new WrittenTable(4, 3, secret);
  const prepared = await prepareTable(table, everyChange);
  const heard = await hide(prepared);
  const [jonas] = others();
  if (jonas === undefined) throw new Error('Nobody brings the version back');
  const later = randomUUID();
  await save(newNote(later, { x: 9_000, order: scene.nextOrder() }));

  const before = await restoreAs(jonas.client, scene.version);

  // The note is not in the version, so its end shows that the change has arrived.
  await heardEverywhere(
    ({ channel, text }) =>
      channel === 'entries' && text.includes(`{"op":"delete","object":"${later}"}`),
  );
  for (const stand of [prepared.stand, { ...prepared.stand, seq: 0 }]) {
    await Promise.all(others().map((observer) => observer.connect(stand)));
  }
  await readVersions(scene.version, before);
  const answered = heard().filter(({ channel }) => channel === 'jonas: GET version');
  expect(answered.map(({ text }) => text.slice(0, 3))).toEqual(['200', '200']);
  expect([secret, removedText, ...table.ids].flatMap((each) => tracesOf(each, heard()))).toEqual(
    [],
  );
});

it('WRK-13 AK2, AK5: with a version from while the table was hidden brought back after showing it should tell nobody about it before or once it is hidden again', async () => {
  const table = new WrittenTable(4, 3, secret);
  const prepared = await prepareTable(table, everyChange);
  const words = [secret, removedText, ...table.ids];
  const heard = await hide(prepared);
  const between = await keepAs(scene.owner);
  await readVersions(between);
  const whileHidden = heard();
  await ask(`frames/${prepared.frame}/show`);
  const seen = async (): Promise<string> =>
    JSON.stringify((await scene.owner.request('GET', `/api/boards/${scene.board}/document`)).body);
  await vi.waitUntil(async () => (await seen()).includes(table.id), patience);

  // Holds the table, because it was open right before.
  scene.version = await restoreAs(scene.owner, between);

  await vi.waitUntil(async () => !(await seen()).includes(table.id), patience);
  const again = await heardAfterHiding({ ...prepared, stand: await scene.stand() });
  expect(words.flatMap((each) => tracesOf(each, whileHidden))).toEqual([]);
  expect(words.flatMap((each) => tracesOf(each, again))).toEqual([]);
});
