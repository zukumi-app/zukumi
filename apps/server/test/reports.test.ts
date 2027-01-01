import { randomUUID } from 'node:crypto';
import { idSchema, type Id, type Operation } from '@zukumi/model';
import { boardReportsSchema, meSchema, notificationPageSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';
import { PresentPeople } from '../src/bus/present-people.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import { idIn, type Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let first: TestServer;
let second: TestServer;
/** Owns the boards. */
let aylin: Client;
/** May moderate, on the second instance. */
let jonas: Client;
/** May comment. */
let mira: Client;
/** May only view. */
let emil: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
});

beforeEach(async () => {
  // Reports are limited by the hour, so everybody may report again.
  for (const server of [first, second]) server.advanceTime(60 * 60_000);
  [aylin, jonas, mira, emil] = await Promise.all([
    first.signIn('aylin'),
    second.signIn('jonas'),
    first.signIn('mira'),
    first.signIn('emil'),
  ]);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

function change(board: Id, ...operations: Operation[]): Promise<void> {
  return changeAs(aylin, board, ...operations);
}

async function changeAs(client: Client, board: Id, ...operations: Operation[]): Promise<void> {
  const connection = await join(client, board);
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
  await change(board, newNote(note), newText(note, 'Something rude'));
  return { board, note };
}

function report(client: Client, board: Id, object: Id) {
  return client.request('POST', `/api/boards/${board}/reports`, { body: { object } });
}

function reportComment(client: Client, board: Id, thread: Id, comment: Id) {
  return client.request('POST', `/api/boards/${board}/reports`, { body: { thread, comment } });
}

/** A comment on the object, or next to everything. */
async function addComment(board: Id, object?: Id): Promise<{ thread: Id; comment: Id }> {
  const [thread, comment] = [randomUUID(), randomUUID()];
  const anchor =
    object === undefined ? { type: 'point', at: { x: 0, y: 0 } } : { type: 'object', object };
  const body = [{ type: 'text', text: 'Something rude' }];
  const { status } = await aylin.request('POST', `/api/boards/${board}/comments`, {
    body: { id: thread, comment, anchor, body },
  });
  if (status !== 201) throw new Error(`The comment was refused with ${String(status)}`);
  return { thread, comment };
}

/** The longest time until a new report shows up. */
function waitUntilShown(): void {
  for (const server of [first, second]) server.advanceTime(5 * 60_000);
}

async function reportsOn(board: Id) {
  const { reports } = await jonas.get(`/api/boards/${board}/reports`, boardReportsSchema);
  return reports;
}

it('ZUS-11 AK1: with the right to view only should be able to report an object', async () => {
  const { board, note } = await boardWithNote();

  const { status } = await report(emil, board, note);

  waitUntilShown();
  expect(status).toBe(204);
  expect(await reportsOn(board)).toMatchObject([{ object: note }]);
});

it('ZUS-11 AK2: with a new report should not list it at once, because the selection shows who it was', async () => {
  const { board, note } = await boardWithNote();
  const connection = await join(jonas, board);
  await report(emil, board, note);

  for (const server of [first, second]) server.advanceTime(59_000);

  const early = await reportsOn(board);
  // Whatever comes later proves that a notice would have arrived by now.
  await change(board, newNote(randomUUID()));
  await connection.next('entries');
  expect(early).toEqual([]);
  expect(connection.of('changed')).toEqual([]);
});

it('ZUS-11 AK2: with several reports at the same moment should show them at different ones', async () => {
  const { board, note } = await boardWithNote();
  const others = Array.from({ length: 5 }, () => randomUUID());
  await change(board, ...others.map((id) => newNote(id)));

  for (const object of [note, ...others]) await report(emil, board, object);

  const rows = await first.database
    .selectFrom('report')
    .select('shown_at')
    .where('board_id', '=', board)
    .execute();
  const moments = rows.map(({ shown_at: shownAt }) => shownAt.getTime());
  expect(Math.max(...moments) - Math.min(...moments)).toBeGreaterThan(1_000);
});

it('ZUS-11 AK1: with a comment reported should name the comment and its thread', async () => {
  const { board, note } = await boardWithNote();
  const reported = await addComment(board, note);

  const { status } = await reportComment(emil, board, reported.thread, reported.comment);

  waitUntilShown();
  expect(status).toBe(204);
  expect(await reportsOn(board)).toMatchObject([reported]);
});

it('ZUS-11 AK2: with several reports of one comment should list it once', async () => {
  const { board } = await boardWithNote();
  const { thread, comment } = await addComment(board);

  await Promise.all([emil, mira].map((client) => reportComment(client, board, thread, comment)));

  waitUntilShown();
  expect(await reportsOn(board)).toHaveLength(1);
});

it.each<[string, (board: Id, note: Id, about: { thread: Id; comment: Id }) => Promise<unknown>]>([
  [
    'the comment deleted',
    (...[board, , { thread, comment }]) =>
      aylin.request('DELETE', `/api/boards/${board}/comments/${thread}/${comment}`),
  ],
  ['its note deleted', (board, note) => change(board, { op: 'delete', object: note })],
])('with %s should neither list its report nor take another one', async (...[, remove]) => {
  const { board, note } = await boardWithNote();
  const about = await addComment(board, note);
  await reportComment(emil, board, about.thread, about.comment);

  await remove(board, note, about);

  waitUntilShown();
  const { status } = await reportComment(mira, board, about.thread, about.comment);
  expect(await reportsOn(board)).toEqual([]);
  expect(status).toBe(404);
});

it('with a comment of another board should refuse the report', async () => {
  const [one, other] = [await boardWithNote(), await boardWithNote()];
  const { thread, comment } = await addComment(one.board);

  const { status } = await reportComment(emil, other.board, thread, comment);

  expect(status).toBe(404);
});

it('ZUS-11 AK2: with a report should store and show nowhere who has made it', async () => {
  const { board, note } = await boardWithNote();
  await report(emil, board, note);

  const { body } = await jonas.request('GET', `/api/boards/${board}/reports`);

  const rows = await first.database
    .selectFrom('report')
    .selectAll()
    .where('board_id', '=', board)
    .execute();
  expect(JSON.stringify([body, rows])).not.toContain(accountOf('emil'));
  expect(rows).toHaveLength(1);
});

it('ZUS-11 AK2: with several reports of one object should list it once', async () => {
  const { board, note } = await boardWithNote();

  await Promise.all([emil, mira].map((client) => report(client, board, note)));

  waitUntilShown();
  expect(await reportsOn(board)).toHaveLength(1);
});

it('ZUS-11 AK2: with a report should tell people who may moderate and nobody else', async () => {
  const { board, note } = await boardWithNote();
  const [moderator, other] = [await join(jonas, board), await join(mira, board)];

  await report(emil, board, note);
  waitUntilShown();

  const { area } = await moderator.next('changed');
  // Whatever comes later proves that the notice would have arrived by now.
  await change(board, newNote(randomUUID()));
  await other.next('entries');
  expect(area).toBe('reports');
  expect(other.of('changed')).toEqual([]);
});

it('ZUS-11 AK2: with only one other person named to moderate should also tell the owner', async () => {
  const { board, note } = await boardWithNote();
  await aylin.request('PUT', `/api/boards/${board}/workshop/facilitators`, {
    body: { mode: 'named', named: [accountOf('jonas')] },
  });
  const owner = await join(aylin, board);

  await report(emil, board, note);
  waitUntilShown();

  const { area } = await owner.next('changed');
  const { reports } = await aylin.get(`/api/boards/${board}/reports`, boardReportsSchema);
  expect(area).toBe('reports');
  expect(reports).toMatchObject([{ object: note }]);
});

/** Everything the person finds under the bell about this board. */
async function noticesFor(client: Client, board: Id) {
  const { items } = await client.get('/api/me/notifications', notificationPageSchema);
  return items.filter((item) => item.board.id === board);
}

const rawPageSchema = z.object({
  items: z.array(z.looseObject({ board: z.looseObject({ id: idSchema }) })),
});

/** The same as the server has sent it, with fields a browser would not know. */
async function rawNoticesFor(client: Client, board: Id) {
  const { items } = await client.get('/api/me/notifications', rawPageSchema);
  return items.filter((item) => item.board.id === board);
}

/** All that a notification may say about a report. */
function noticeAbout(board: Id) {
  return {
    id: expect.any(String) as unknown,
    kind: 'reported',
    at: expect.any(String) as unknown,
    isRead: false,
    board: { id: board, name: expect.any(String) as unknown },
    target: {},
    by: null,
  };
}

/** The instances look for due reports several times a second. */
async function untilTold(board: Id): Promise<void> {
  await expect
    .poll(async () => {
      const untold = await first.database
        .selectFrom('report')
        .select('id')
        .where('board_id', '=', board)
        .where('is_told', '=', false)
        .execute();
      return untold.length;
    })
    .toBe(0);
}

it('ZUS-11 AK4: with a moderator elsewhere should notify them later, without saying what or who', async () => {
  const { board, note } = await boardWithNote();
  await report(emil, board, note);
  const early = await noticesFor(jonas, board);
  waitUntilShown();

  await untilTold(board);

  const notices = await rawNoticesFor(jonas, board);
  expect(early).toEqual([]);
  expect(notices).toEqual([noticeAbout(board)]);
  expect(JSON.stringify(notices)).not.toMatch(
    new RegExp([note, accountOf('emil'), accountOf('aylin'), 'rude'].join('|')),
  );
});

it('ZUS-11 AK4: with the kind switched off should not notify the moderator', async () => {
  const { board, note } = await boardWithNote();
  const { preferences } = await jonas.get('/api/me', meSchema);
  const { notifications } = preferences;
  const choose = (reported: boolean) =>
    jonas.request('PATCH', '/api/me/preferences', {
      body: { notifications: { ...notifications, reported } },
    });
  await choose(false);
  await report(emil, board, note);
  waitUntilShown();

  await untilTold(board);

  await choose(true);
  expect(await noticesFor(jonas, board)).toEqual([]);
  expect(await noticesFor(aylin, board)).toHaveLength(1);
});

it('ZUS-11 AK4: with people who may not moderate should not notify them', async () => {
  const { board, note } = await boardWithNote();
  await report(emil, board, note);
  waitUntilShown();

  await untilTold(board);

  const notices = await Promise.all([mira, emil].map((client) => noticesFor(client, board)));
  expect(notices).toEqual([[], []]);
});

it('ZUS-11 AK4: with a moderator who has the board open should only tell them there', async () => {
  const { board, note } = await boardWithNote();
  const moderator = await join(jonas, board);
  const present = async () => (await first.app.get(PresentPeople).on([board])).get(board) ?? [];
  await expect
    .poll(async () => (await present()).map(({ id }) => id))
    .toEqual([accountOf('jonas')]);
  await report(emil, board, note);
  waitUntilShown();

  await moderator.next('changed', ({ area }) => area === 'reports');

  await untilTold(board);
  expect(await noticesFor(jonas, board)).toEqual([]);
  expect(await noticesFor(aylin, board)).toHaveLength(1);
});

it('ZUS-11 AK5: with something reported on the team board of its author should notify whoever runs the team', async () => {
  const created = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = idIn(created);
  for (const [person, role] of [
    ['jonas', 'member'],
    ['mira', 'admin'],
  ] as const) {
    await aylin.request('PUT', `/api/teams/${team}/members/${accountOf(person)}`, {
      body: { role },
    });
  }
  const begun = await jonas.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  const board = idIn(begun);
  await jonas.request('PUT', `/api/boards/${board}/workshop/facilitators`, {
    body: { mode: 'named', named: [accountOf('jonas')] },
  });
  await jonas.share(board, accountOf('emil'), 'view');
  const note = randomUUID();
  await changeAs(jonas, board, newNote(note), newText(note, 'Something rude'));
  await report(emil, board, note);
  waitUntilShown();

  await untilTold(board);

  const notices = [...(await rawNoticesFor(aylin, board)), ...(await rawNoticesFor(mira, board))];
  expect(notices).toEqual([noticeAbout(board), noticeAbout(board)]);
  expect(JSON.stringify(notices)).not.toMatch(
    new RegExp([note, accountOf('jonas'), accountOf('emil'), 'rude'].join('|')),
  );
});

it('ZUS-11 AK4: with several reports on a board should notify once until it is read', async () => {
  const { board, note } = await boardWithNote();
  const others = [randomUUID(), randomUUID()];
  await change(board, ...others.map((id) => newNote(id)));
  for (const object of [note, others[0] ?? '']) await report(emil, board, object);
  waitUntilShown();
  await untilTold(board);
  const unread = await noticesFor(jonas, board);
  await jonas.request('PUT', '/api/me/notifications/read', {
    body: { ids: unread.map(({ id }) => id) },
  });

  await report(emil, board, others[1] ?? '');
  waitUntilShown();
  await untilTold(board);

  expect(unread).toHaveLength(1);
  expect((await noticesFor(jonas, board)).map(({ isRead }) => isRead)).toEqual([false, true]);
});

it('with the object deleted should no longer list the report', async () => {
  const { board, note } = await boardWithNote();
  await report(emil, board, note);

  await change(board, { op: 'delete', object: note });

  waitUntilShown();
  expect(await reportsOn(board)).toEqual([]);
});

it('ZUS-11 AK2: with a report resolved should list it again only after another report', async () => {
  const { board, note } = await boardWithNote();
  await report(emil, board, note);
  waitUntilShown();
  const [open] = await reportsOn(board);

  await jonas.request('DELETE', `/api/boards/${board}/reports/${open?.id ?? ''}`);

  const resolved = await reportsOn(board);
  await report(emil, board, note);
  waitUntilShown();
  expect(resolved).toEqual([]);
  expect(await reportsOn(board)).toHaveLength(1);
});

it('B8: with too many reports in an hour should refuse further ones', async () => {
  const { board, note } = await boardWithNote();
  const statuses: number[] = [];

  for (let count = 0; count <= 20; count += 1) {
    statuses.push((await report(emil, board, note)).status);
  }

  expect(statuses.slice(0, 20).every((status) => status === 204)).toBe(true);
  expect(statuses.at(-1)).toBe(429);
});

it.each([
  ['report an object that does not exist', (board: Id) => report(emil, board, randomUUID()), 404],
  [
    'read the reports without the right to moderate',
    (board: Id) => mira.request('GET', `/api/boards/${board}/reports`),
    403,
  ],
  [
    'resolve a report without the right to moderate',
    (board: Id) => mira.request('DELETE', `/api/boards/${board}/reports/${randomUUID()}`),
    403,
  ],
])('with an attempt to %s should refuse it', async (...[, attempt, status]) => {
  const { board } = await boardWithNote();

  const answer = await attempt(board);

  expect(answer.status).toBe(status);
});

it.each([
  ['GET', '/reports'],
  ['POST', '/reports'],
  ['DELETE', `/reports/${randomUUID()}`],
])(
  'ZUG-10 AK2: with no access should answer %s %s as if there was no board',
  async (method, path) => {
    const board = await aylin.createBoard();

    const { status } = await emil.request(method, `/api/boards/${board}${path}`, {
      ...(path === '/reports' && method === 'POST' && { body: { object: randomUUID() } }),
    });

    expect(status).toBe(404);
  },
);
