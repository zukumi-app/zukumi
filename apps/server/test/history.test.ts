import { randomUUID } from 'node:crypto';
import {
  boardVersionSchema,
  deletedPageSchema,
  limits,
  plainText,
  restoredVersionSchema,
  versionContentsSchema,
  versionPageSchema,
  type BoardVersion,
  type DeletedStep,
  type Id,
  type Operation,
  type RoundSettings,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import { insertRound } from '../src/rounds/round-store.ts';
import { Browser } from './support/browser.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { asKeeper, createFiles, tablesWith } from './support/keeper.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const minuteMs = 60_000;
let server: TestServer;
let other: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  other = await startServer({ databaseUrl: server.databaseUrl });
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), other.signIn('jonas')]);
});

afterAll(async () => {
  await Promise.all([server.close(), other.close()]);
});

const area = { x: 0, y: 0, width: 1_200, height: 800 };
const wholeView: RoundSettings = {
  center: { x: 600, y: 400 },
  area: { type: 'view', rect: area },
  durationMs: null,
  names: 'shown',
  others: 'sheets',
  look: null,
};

async function sharedBoard(right = 'edit'): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), right);
  return board;
}

/** Changes the board like a browser and waits until it is saved. */
async function work(board: Id, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('Not accepted');
}

async function write(board: Id, text: string, note: Id = randomUUID()): Promise<Id> {
  await work(board, newNote(note), newText(note, text));
  return note;
}

async function textsOn(board: Id): Promise<string[]> {
  const { objects } = await server.app.get(Documents).open(board);
  return objects.map((object) => plainText(textOf(object).content)).toSorted();
}

async function versionsOf(board: Id): Promise<BoardVersion[]> {
  return (await aylin.get(`/api/boards/${board}/versions`, versionPageSchema)).items;
}

/** Nobody waits for a version the server makes by itself, so it can arrive a little later. */
async function automaticVersionsOf(board: Id): Promise<BoardVersion[]> {
  await expect.poll(async () => (await versionsOf(board)).length).toBeGreaterThan(0);
  // Waits for others that are being saved.
  await whileVersionsWait(async () => undefined);
  return versionsOf(board);
}

async function keep(board: Id, name = 'Milestone'): Promise<BoardVersion> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, { body: { name } });
  return boardVersionSchema.parse(body);
}

const restore = (client: Client, board: Id, version: Id) =>
  client.request('POST', `/api/boards/${board}/versions/${version}/restore`);

const copyOfVersion = (client: Client, board: Id, version: Id) =>
  client.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'As it was', withVoteResults: false, version },
  });

async function textsOf(board: Id, version: Id): Promise<string[]> {
  const path = `/api/boards/${board}/versions/${version}`;
  const { objects } = await aylin.get(path, versionContentsSchema);
  return objects.map((object) => plainText(textOf(object).content)).toSorted();
}

function newFrame(object: Id): Operation {
  const place = { x: 9_000, y: 9_000, order: 'V00009', position: 'V00000' };
  return {
    op: 'create',
    object,
    kind: 'frame',
    props: { ...place, width: 100, height: 100, fill: 'none' },
  };
}

/** Everything the server has ordered, also what had to wait after a refusal. */
async function executeOrders(): Promise<unknown[]> {
  const place = await createFiles();
  const keeper = connect(asKeeper(server.databaseUrl));
  const failures: unknown[] = [];
  const later = new Date(Date.now() + 60 * minuteMs);
  for (;;) {
    const executed = await executeNextOrder(keeper, place.files, later);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  await place.remove();
  return failures;
}

/** Waits for versions that are being saved, and keeps new ones waiting while something happens. */
async function whileVersionsWait<T>(act: () => Promise<T>): Promise<T> {
  return server.database.transaction().execute(async (transaction) => {
    await sql`lock table board_version in share mode`.execute(transaction);
    return act();
  });
}

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(server.database);
  return rows.length;
}

async function deletedOn(board: Id): Promise<DeletedStep[]> {
  return (await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema)).items;
}

function advance(milliseconds: number): void {
  for (const each of [server, other]) each.advanceTime(milliseconds);
}

it('SVE-03 AK1: with changes within ten minutes should make one version of what was before', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);

  await write(board, 'Second');
  await write(board, 'Third');

  const versions = await automaticVersionsOf(board);
  expect(versions).toMatchObject([{ kind: 'automatic', name: null, by: null }]);
  expect(await textsOf(board, versions[0]?.id ?? '')).toEqual(['First']);
});

it.each([
  ['nine', 1, 9],
  ['ten', 2, 10],
])(
  'SVE-03 AK1: with the next change %s minutes after a version should have %i',
  async (_case, count, minutes) => {
    const board = await sharedBoard();
    await write(board, 'First');
    advance(10 * minuteMs);
    await write(board, 'Second');
    await automaticVersionsOf(board);
    advance(minutes * minuteMs);

    await write(board, 'Third');

    await expect.poll(async () => (await automaticVersionsOf(board)).length).toBe(count);
  },
);

it('SVE-03 AK1: with writing on two instances at once should make one version only', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);
  const copies = await Promise.all(
    [server, other].map(({ app }) => app.get(Documents).follow(board, () => undefined)),
  );

  await Promise.all(
    copies.map(({ copy }) => copy.submit(accountOf('aylin'), [transaction(newNote(randomUUID()))])),
  );

  for (const { leave } of copies) leave();
  expect(await automaticVersionsOf(board)).toHaveLength(1);
});

it('Q-10: with a version that takes long to save should let others write meanwhile', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);

  const texts = await whileVersionsWait(async () => {
    await write(board, 'Second');
    await write(board, 'Third');
    return textsOn(board);
  });

  expect(texts).toEqual(['First', 'Second', 'Third']);
  expect(await automaticVersionsOf(board)).toHaveLength(1);
});

it('SVE-04 AK4: with something erased while a version is being saved should make none', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);

  await whileVersionsWait(async () => {
    await write(board, 'Second');
    await expect.poll(waitingForLock).toBe(1);
    // As the keeper does it when it deletes for good.
    await server.database
      .updateTable('board')
      .set({ forgotten_seq: 1 })
      .where('id', '=', board)
      .execute();
  });

  await expect.poll(waitingForLock).toBe(0);
  await whileVersionsWait(async () => undefined);
  expect(await versionsOf(board)).toEqual([]);
});

it('SVE-03 AK1: with the right to edit should keep the board under a name', async () => {
  const board = await sharedBoard();
  await write(board, 'Lamps');

  const { status, body } = await jonas.request('POST', `/api/boards/${board}/versions`, {
    body: { name: ' After the workshop ' },
  });

  const version = boardVersionSchema.parse(body);
  expect(status).toBe(201);
  expect(version).toMatchObject({
    kind: 'named',
    name: 'After the workshop',
    by: { id: accountOf('jonas') },
  });
  expect(await textsOf(board, version.id)).toEqual(['Lamps']);
});

it.each(['view', 'comment'])(
  'SVE-03 AK1: with the right "%s" should show nothing of the past',
  async (right) => {
    const board = await sharedBoard(right);
    const { id } = await keep(board);
    const path = `/api/boards/${board}`;

    const answers = [
      await jonas.request('GET', `${path}/versions`),
      await jonas.request('POST', `${path}/versions`, { body: { name: 'Mine' } }),
      await jonas.request('GET', `${path}/versions/${id}`),
      await restore(jonas, board, id),
      await jonas.request('GET', `${path}/deleted`),
    ];

    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
  },
);

it('SVE-03 AK1: with more versions than fit on a page should list each exactly once, and none of another board', async () => {
  const [board, another] = [await sharedBoard(), await sharedBoard()];
  // The page ends among versions that were made at the same moment.
  const at = (index: number) => new Date(Date.UTC(2026, 11, index < 90 ? 3 : index < 130 ? 2 : 1));
  const versionAt = (id: Id, index: number, on = board) => ({
    ...{ id, board_id: on, seq: 0, kind: 'automatic' as const, name: null },
    ...{ created_at: at(index), created_by: null, objects: '[]' },
  });
  const ids = Array.from({ length: 150 }, () => randomUUID());
  await server.database
    .insertInto('board_version')
    .values([
      ...ids.map((id, index) => versionAt(id, index)),
      versionAt(randomUUID(), 100, another),
    ])
    .execute();
  const path = `/api/boards/${board}/versions`;
  const first = await aylin.get(path, versionPageSchema);

  const second = await aylin.get(`${path}?cursor=${first.next ?? ''}`, versionPageSchema);

  const found = [...first.items, ...second.items];
  expect([first.items.length, second.items.length, second.next]).toEqual([100, 50, null]);
  expect(found.map(({ id }) => id).toSorted()).toEqual(ids.toSorted());
  const times = found.map((version) => version.at);
  expect(times).toEqual(times.toSorted().toReversed());
});

it('ZUG-10 AK2: with a version of another board should not find it', async () => {
  const [board, elsewhere] = [await sharedBoard(), await sharedBoard()];
  const { id } = await keep(elsewhere);

  const answers = [
    await aylin.request('GET', `/api/boards/${board}/versions/${id}`),
    await restore(aylin, board, id),
    await aylin.request('DELETE', `/api/boards/${board}/versions/${id}`),
  ];

  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
});

it('SVE-03 AK2: with a version shown should contain no editing state', async () => {
  const board = await sharedBoard();
  await write(board, 'Lamps');
  const { id } = await keep(board);

  const { objects } = await aylin.get(`/api/boards/${board}/versions/${id}`, versionContentsSchema);

  expect(objects.map((object) => textOf(object).state)).toEqual(['']);
});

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

it('SVE-03 AK2: with a version opened as a new board should leave the old one alone', async () => {
  const board = await sharedBoard();
  await write(board, 'Then');
  const { id } = await keep(board);
  await write(board, 'Now');

  const { status, body } = await copyOfVersion(aylin, board, id);

  expect(status).toBe(201);
  expect(await textsOn((body as { id: Id }).id)).toEqual(['Then']);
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
      place: { type: 'team', team: (created.body as { id: Id }).id, project: null },
    },
  });
  const board = (body as { id: Id }).id;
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

  expect(body).toEqual({ before: null });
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
  await insertRound(server.database, board, wholeView, { rect: area, from: null }, new Date());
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

it('SVE-03 AK1: with a name for an automatic version should keep it for good', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);
  await write(board, 'Second');
  const [version] = await automaticVersionsOf(board);

  const { body } = await aylin.request(
    'PATCH',
    `/api/boards/${board}/versions/${version?.id ?? ''}`,
    { body: { name: 'Good start' } },
  );

  expect(body).toMatchObject({ id: version?.id, kind: 'named', name: 'Good start', by: null });
});

it('SVE-03 AK1: with a hundred unnamed versions of people should drop their oldest and none of the server', async () => {
  const board = await sharedBoard();
  const named = await keep(board);
  const old = Array.from({ length: limits.automaticVersions }, () => randomUUID());
  const madeByServer = randomUUID();
  await server.database
    .insertInto('board_version')
    .values(
      [madeByServer, ...old].map((id, index) => ({
        id,
        board_id: board,
        seq: 0,
        kind: 'automatic' as const,
        name: null,
        created_at: new Date(index),
        created_by: id === madeByServer ? null : accountOf('aylin'),
        objects: '[]',
      })),
    )
    .execute();

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: null },
  });

  const rows = await server.database
    .selectFrom('board_version')
    .select('id')
    .where('board_id', '=', board)
    .execute();
  const left = rows.map(({ id }) => id);
  const { id, ...version } = boardVersionSchema.parse(body);
  expect(status).toBe(201);
  expect(version).toMatchObject({
    kind: 'automatic',
    name: null,
    by: { id: accountOf('aylin') },
  });
  expect(new Set(left)).toEqual(new Set([named.id, madeByServer, id, ...old.slice(1)]));
});

it('SVE-03 AK1: with sixty named versions in an hour should refuse more, but never a safeguard', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  const board = await client.createBoard();
  const ask = async (name: string | null) =>
    (await client.request('POST', `/api/boards/${board}/versions`, { body: { name } })).status;
  for (let count = 0; count < 60; count += 1) await ask('Again');
  own.advanceTime(59 * minuteMs);

  const during = [await ask('Too much'), await ask(null)];

  own.advanceTime(2 * minuteMs);
  const after = await ask('Allowed again');
  await own.close();
  expect([...during, after]).toEqual([429, 201, 201]);
});

it('SVE-03 AK1: with more safeguards in a minute than anybody needs should refuse until it is over', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  const board = await client.createBoard();
  const { copy, leave } = await own.app.get(Documents).follow(board, () => undefined);
  const ask = async () => {
    await copy.submit(accountOf('aylin'), [transaction(newNote(randomUUID()))]);
    const { status } = await client.request('POST', `/api/boards/${board}/versions`, {
      body: { name: null },
    });
    return status;
  };
  const usual: number[] = [];
  for (let count = 0; count < 20; count += 1) usual.push(await ask());

  const refused = await ask();

  own.advanceTime(minuteMs);
  const after = await ask();
  leave();
  await own.close();
  expect(new Set(usual)).toEqual(new Set([201]));
  expect([refused, after]).toEqual([429, 201]);
});

it('SVE-03 AK1: with nothing changed since a safeguard should not save the board again', async () => {
  const board = await sharedBoard();
  await write(board, 'Lamps');
  const safeguard = async () => {
    const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
      body: { name: null },
    });
    return boardVersionSchema.parse(body).id;
  };
  const first = await safeguard();

  const second = await safeguard();

  await write(board, 'Shelves');
  const third = await safeguard();
  expect(second).toBe(first);
  expect(third).not.toBe(first);
  expect(await textsOf(board, third)).toEqual(['Lamps', 'Shelves']);
});

it('SVE-03 AK1: with a hundred named versions should refuse another one', async () => {
  const board = await sharedBoard();
  await server.database
    .insertInto('board_version')
    .values(
      Array.from({ length: limits.namedVersions }, (_, index) => ({
        id: randomUUID(),
        board_id: board,
        seq: 0,
        kind: 'named' as const,
        name: `Version ${String(index)}`,
        created_at: new Date(),
        created_by: null,
        objects: '[]',
      })),
    )
    .execute();

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'One more' },
  });

  expect(status).toBe(409);
  expect(body).toMatchObject({ code: 'too_many_versions' });
});

it.each([
  ['edit', 403, 1],
  ['full', 204, 0],
])(
  'SVE-03: with the right "%s" should answer %i to deleting a version',
  async (right, status, left) => {
    const board = await sharedBoard(right);
    const { id } = await keep(board);

    const answer = await jonas.request('DELETE', `/api/boards/${board}/versions/${id}`);

    expect(answer.status).toBe(status);
    expect(await versionsOf(board)).toHaveLength(left);
  },
);

it('VWC-01 AK1: with a version deleted should record who has done it and which one it was, but not its name', async () => {
  const board = await sharedBoard();
  const { id } = await keep(board);
  await aylin.request('DELETE', `/api/boards/${board}/versions/${id}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'before', 'after'])
    .where('action', '=', 'board.version_deleted')
    .where('target_id', '=', board)
    .execute();

  expect(events).toEqual([
    {
      ...{ actor_id: accountOf('aylin'), target_type: 'board' },
      ...{ before: { type: 'version', id }, after: null },
    },
  ]);
});

it('SVE-04 AK1: with deleted objects should list them by step with their contents', async () => {
  const board = await sharedBoard();
  const [first, second, third] = [
    await write(board, 'One'),
    await write(board, 'Two'),
    await write(board, 'Three'),
  ];
  await work(board, { op: 'delete', object: first }, { op: 'delete', object: second });
  await work(board, { op: 'delete', object: third });

  const steps = await deletedOn(board);

  expect(steps.map(({ ids }) => ids.toSorted())).toEqual([[third], [first, second].toSorted()]);
  expect(steps[0]?.objects.map((object) => plainText(textOf(object).content))).toEqual(['Three']);
  expect(steps[0]?.objects).toMatchObject([{ props: { author: null } }]);
});

/** How long the organization keeps deleted objects. */
async function setDays(days: number): Promise<void> {
  await server.database.updateTable('organization').set({ deleted_object_days: days }).execute();
}

it('SVE-04 AK1: with deleted objects should say when it was and how long they stay', async () => {
  const board = await sharedBoard();
  const object = await write(board, 'One');
  await setDays(7);
  const before = Date.now();
  await work(board, { op: 'delete', object });

  const { items, keptDays } = await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema);

  await setDays(30);
  expect(keptDays).toBe(7);
  expect(Date.parse(items[0]?.at ?? '')).toBeGreaterThanOrEqual(before);
});

it('SVE-04 AK2: with a step brought back should no longer list it', async () => {
  const board = await sharedBoard();
  const notes = [await write(board, 'One'), await write(board, 'Two')];
  await work(board, ...notes.map((object): Operation => ({ op: 'delete', object })));
  const [step] = await deletedOn(board);

  await work(board, ...(step?.ids ?? []).map((object): Operation => ({ op: 'restore', object })));

  expect(await textsOn(board)).toEqual(['One', 'Two']);
  expect(await deletedOn(board)).toEqual([]);
});

it('SVE-04 AK1: with more steps than fit on a page should list each exactly once', async () => {
  const board = await sharedBoard();
  for (let count = 0; count < 23; count += 1) {
    await work(board, { op: 'delete', object: await write(board, 'Gone') });
  }
  const first = await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema);

  const second = await aylin.get(
    `/api/boards/${board}/deleted?cursor=${first.next ?? ''}`,
    deletedPageSchema,
  );

  const seqs = [...first.items, ...second.items].map(({ seq }) => seq);
  expect(new Set(seqs).size).toBe(23);
  expect(second.next).toBeNull();
});

it.each([
  ['view', 403],
  ['comment', 403],
  ['edit', 403],
  ['full', 202],
])(
  'SVE-04 AK4: with the right "%s" should answer %i to deleting for good',
  async (right, expected) => {
    const board = await sharedBoard(right);
    await work(board, { op: 'delete', object: await write(board, 'Gone') });
    const [step] = await deletedOn(board);

    const { status } = await jonas.request('POST', `/api/boards/${board}/deleted/erase`, {
      body: { steps: [step?.seq] },
    });

    expect(status).toBe(expected);
  },
);

it('SVE-04 AK4: with a step erased should let nobody bring it back meanwhile', async () => {
  const board = await sharedBoard();
  const note = await write(board, 'Gone');
  await work(board, { op: 'delete', object: note });
  const [step] = await deletedOn(board);

  const { status } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });

  await work(board, { op: 'restore', object: note });
  expect(status).toBe(202);
  expect(await textsOn(board)).toEqual([]);
  expect(await deletedOn(board)).toEqual([]);
});

it('VWC-01 AK1: with objects erased for good should record how many, but not which', async () => {
  const board = await sharedBoard();
  const [first, second] = [await write(board, 'Quandelbirne'), await write(board, 'Gone')];
  await work(board, { op: 'delete', object: first }, { op: 'delete', object: second });
  const [step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'before', 'after'])
    .where('action', '=', 'board.objects_erased')
    .where('target_id', '=', board)
    .execute();

  expect(events).toEqual([
    { actor_id: accountOf('aylin'), target_type: 'board', before: null, after: 2 },
  ]);
});

it('SVE-04 AK4: with a step erased should show, restore and copy no version with it', async () => {
  const secret = 'Quandelbirne';
  const board = await sharedBoard();
  const [frame, gone] = [randomUUID(), await write(board, secret)];
  await work(board, newFrame(frame), { op: 'set', object: gone, props: { parent: frame } });
  const inside = await write(board, 'Stays');
  await work(board, { op: 'set', object: inside, props: { parent: frame } });
  const { id } = await keep(board);
  await work(
    board,
    { op: 'delete', object: gone },
    { op: 'delete', object: inside },
    { op: 'delete', object: frame },
  );
  const [step] = await deletedOn(board);
  await write(board, 'Later');
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });

  const failures = await executeOrders();

  const copy = await copyOfVersion(aylin, board, id);
  await restore(aylin, board, id);
  expect(failures.at(-1)).toBeNull();
  expect(await textsOf(board, id)).toEqual([]);
  expect(await textsOn((copy.body as { id: Id }).id)).toEqual([]);
  expect(await textsOn(board)).toEqual([]);
  expect(await tablesWith(server.database, secret)).toEqual([]);
});

it('SVE-03 AK2: with an object whose period is over should still bring it back from a named version', async () => {
  const board = await sharedBoard();
  const note = await write(board, 'Long gone');
  const { id } = await keep(board);
  await work(board, { op: 'delete', object: note });
  await sql`
    update deleted_object set deleted_at = now() - interval '31 days'
    where object_id = ${note}::uuid
  `.execute(server.database);
  await server.app.get(Documents).renewSnapshot(board);
  const keeper = connect(asKeeper(server.databaseUrl));
  const result = await runRetentionIfDue(keeper, new Date());
  await keeper.destroy();

  const { status } = await restore(aylin, board, id);

  expect(result?.failures).toEqual([]);
  expect(result?.counts.objects).toBe(1);
  expect(status).toBe(200);
  expect(await textsOn(board)).toEqual(['Long gone']);
});

it('SVE-04 AK4: with a browser that has missed the deletion should make it load everything', async () => {
  const board = await sharedBoard();
  const gone = await write(board, 'Gone');
  const { epoch, seq } = await server.app.get(Documents).standOf(board);
  await work(board, { op: 'delete', object: gone });
  const [step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });
  await executeOrders();
  // The other instance reads the board for the first time.
  const { copy, leave } = await other.app.get(Documents).follow(board, () => undefined);

  const answers = await Promise.all(
    [seq, step?.seq ?? 0].map((known) =>
      copy.read((contents) => contents.catchUp({ epoch, seq: known }).type),
    ),
  );

  leave();
  expect(answers).toEqual(['reload', 'catch_up']);
});

it('SVE-04 AK4: with only the frame erased should bring back what was in it without it', async () => {
  const board = await sharedBoard();
  const [frame, note] = [randomUUID(), await write(board, 'Stays')];
  await work(board, newFrame(frame), { op: 'set', object: note, props: { parent: frame } });
  const { id } = await keep(board);
  await work(
    board,
    { op: 'set', object: note, props: { parent: null } },
    { op: 'delete', object: frame },
  );
  await work(board, { op: 'delete', object: note });
  const [, step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });
  await executeOrders();

  await restore(aylin, board, id);

  const { objects } = await server.app.get(Documents).open(board);
  expect(objects).toMatchObject([{ id: note, props: { parent: null } }]);
});

it('SVE-04 AK4: with an order the keeper has not executed yet should no longer show it', async () => {
  const board = await sharedBoard();
  const gone = await write(board, 'Gone');
  await write(board, 'Stays');
  const { id } = await keep(board);
  await work(board, { op: 'delete', object: gone });
  const [step] = await deletedOn(board);
  await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: [step?.seq] },
  });

  await restore(aylin, board, id);

  expect(await textsOf(board, id)).toEqual(['Stays']);
  expect(await textsOn(board)).toEqual(['Stays']);
});
