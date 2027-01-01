import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  boardDetailsSchema,
  boardPageSchema,
  problemSchema,
  type BoardSummary,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { PresentPeople } from '../src/bus/present-people.ts';
import { Documents } from '../src/document/documents.ts';
import { repeat } from './support/batches.ts';
import { newNote, transaction } from './support/changes.ts';
import { idIn, type Client } from './support/client.ts';
import { acceptLink, createLink, joinedGuest } from './support/guests.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const view = { center: { x: 120, y: -40 }, zoom: 0.5 };
let server: TestServer;
let aylin: Client;
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterAll(async () => {
  await server.close();
});

function create(client: Client, key: string, body: unknown) {
  return client.request('POST', '/api/boards', { headers: { 'idempotency-key': key }, body });
}

async function limitExport(client: Client, board: Id) {
  const { version } = await client.get(`/api/boards/${board}`, boardDetailsSchema);
  return client.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': `"${String(version)}"` },
    body: { exportRight: 'edit' },
  });
}

async function visit(client: Client, board: Id): Promise<void> {
  await client.request('PUT', `/api/boards/${board}/visit`, { body: { view } });
  // Visits are told apart by the millisecond.
  server.advanceTime(1);
}

async function allBoards(client: Client): Promise<{ pages: number; boards: BoardSummary[] }> {
  const boards: BoardSummary[] = [];
  let pages = 0;
  let next: string | null = '';
  while (next !== null) {
    const cursor: string = next === '' ? '' : `?cursor=${next}`;
    const page = await client.get(`/api/boards${cursor}`, boardPageSchema);
    boards.push(...page.items);
    pages += 1;
    next = page.next;
  }
  return { pages, boards };
}

it('BRD-02 AK2: with a new board should create it as a personal one', async () => {
  const { status, body, headers } = await create(aylin, randomUUID(), {
    name: '  Shelf plan ',
    language: 'de',
  });

  expect(status).toBe(201);
  expect(headers.get('etag')).toBe('"1"');
  expect(boardDetailsSchema.parse(body)).toMatchObject({
    name: 'Shelf plan',
    language: 'de',
    place: { type: 'personal', owner: { id: accountOf('aylin') } },
    right: 'full',
    version: 1,
    view: null,
  });
});

it('with a repeated request should create the board only once', async () => {
  const key = randomUUID();
  const bodies = await Promise.all(
    [1, 2, 3].map(() => create(aylin, key, { name: 'Once', language: 'en' })),
  );

  const ids = bodies.map(({ body }) => boardDetailsSchema.parse(body).id);

  expect(new Set(ids).size).toBe(1);
});

it('with the same key of another person should create an own board', async () => {
  const key = randomUUID();
  const first = await create(aylin, key, { name: 'Hers', language: 'en' });

  const second = await create(jonas, key, { name: 'His', language: 'en' });

  expect(boardDetailsSchema.parse(second.body)).toMatchObject({ name: 'His' });
  expect(first.body).not.toEqual(second.body);
});

it.each([
  ['no name', { name: ' ', language: 'en' }],
  ['a name that is too long', { name: 'a'.repeat(121), language: 'en' }],
  ['a line break in the name', { name: 'a\nb', language: 'en' }],
  ['an unknown language', { name: 'a', language: 'nl' }],
  ['an unknown property', { name: 'a', language: 'en', owner: 'b' }],
])('with %s should not create a board', async (_case, body) => {
  const answer = await create(aylin, randomUUID(), body);

  expect(answer.status).toBe(400);
});

it('with no key against repetition should not create a board', async () => {
  const { status } = await aylin.request('POST', '/api/boards', {
    body: { name: 'a', language: 'en' },
  });

  expect(status).toBe(400);
});

it('with a guest should not create a board', async () => {
  const lotte = await server.signIn('lotte');

  const { status } = await create(lotte, randomUUID(), { name: 'a', language: 'en' });

  expect(status).toBe(403);
});

it('with the known version should rename the board and count up', async () => {
  const board = await aylin.createBoard('Old name');

  const { body, headers } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'New name' },
  });

  expect(boardDetailsSchema.parse(body)).toMatchObject({ name: 'New name', version: 2 });
  expect(headers.get('etag')).toBe('"2"');
});

it('NOT-07 AK1: with another choice of when to show authors should store it', async () => {
  const board = await aylin.createBoard();

  const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { authorDisplay: 'always' },
  });

  const details = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(status).toBe(200);
  expect(details).toMatchObject({ authorDisplay: 'always', name: 'Test board', version: 2 });
});

it('ZUG-11 AK2: with a new board should offer the export to everybody who sees it', async () => {
  const board = await aylin.createBoard();

  const details = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);

  expect(details.exportRight).toBe('view');
});

it('ZUG-11 AK2: with the export limited to editing should tell everybody on the board', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');

  const { status } = await limitExport(aylin, board);

  const details = await jonas.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(status).toBe(200);
  expect(details).toMatchObject({ right: 'view', exportRight: 'edit' });
});

it('ZUG-11 AK2: with the export limited to editing should tell so in the list of boards', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');
  await limitExport(aylin, board);

  const summary = await summaryOf(jonas, board);

  expect(summary).toMatchObject({ right: 'view', exportRight: 'edit' });
});

it('ZUG-11 AK2: with the right to edit should not let people change who may export', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');

  const { status } = await limitExport(jonas, board);

  const details = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(status).toBe(403);
  expect(details.exportRight).toBe('view');
});

it('VWC-01 AK1: with the export limited should record the old and the new right, and nothing if it stays', async () => {
  const board = await aylin.createBoard();
  await limitExport(aylin, board);
  await limitExport(aylin, board);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'before', 'after'])
    .where('target_id', '=', board)
    .execute();

  expect(events).toEqual([
    {
      ...{ action: 'board.export_changed', actor_id: accountOf('aylin') },
      ...{ before: 'view', after: 'edit' },
    },
  ]);
});

it('with an outdated version should keep the newer name', async () => {
  const board = await aylin.createBoard('Old name');
  const change = (name: string) =>
    aylin.request('PATCH', `/api/boards/${board}`, {
      headers: { 'if-match': '"1"' },
      body: { name },
    });
  await change('First');

  const { status, body } = await change('Second');

  expect(status).toBe(412);
  expect(problemSchema.parse(body).code).toBe('version_mismatch');
  expect(await aylin.get(`/api/boards/${board}`, boardDetailsSchema)).toMatchObject({
    name: 'First',
  });
});

it.each([undefined, '1', '*', 'W/"1"'])(
  'with the version %s instead of a tag should refuse the change',
  async (tag) => {
    const board = await aylin.createBoard();

    const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
      headers: { ...(tag !== undefined && { 'if-match': tag }) },
      body: { name: 'New name' },
    });

    expect(status).toBe(400);
  },
);

it('ZFL-02 AK4: with a visit should remember the view of this person only', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');
  await visit(aylin, board);

  const [own, other] = await Promise.all(
    [aylin, jonas].map((client) => client.get(`/api/boards/${board}`, boardDetailsSchema)),
  );

  expect(own?.view).toEqual(view);
  expect(other?.view).toBeNull();
});

it('ZFL-02 AK4: with the canvas of the visit told should remember it, so that another device can fit the view', async () => {
  const board = await aylin.createBoard();
  const seen = { ...view, size: { width: 390, height: 788 } };

  await aylin.request('PUT', `/api/boards/${board}/visit`, { body: { view: seen } });

  const { view: stored } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(stored).toEqual(seen);
});

it('with a visit should note nothing but the month at the board', async () => {
  const board = await aylin.createBoard();
  await visit(aylin, board);

  const { month } = await server.database
    .selectFrom('board')
    .select((builder) => builder.cast<string>('last_used_month', 'text').as('month'))
    .where('id', '=', board)
    .executeTakeFirstOrThrow();

  expect(month).toMatch(/^\d{4}-\d{2}-01$/);
});

it('VWC-05 AK1: with only the administration looking at the board should not count it as used', async () => {
  const board = await aylin.createBoard();
  const month = '2024-10-01';
  const team = idIn(
    await aylin.request('POST', '/api/teams', {
      body: { name: 'Club', color: 'ocean', sign: 'leaf' },
    }),
  );
  await sql`
    update board set last_used_month = ${month}, owner_id = null, team_id = ${team},
      member_default = 'edit'
    where id = ${board}
  `.execute(server.database);
  await server.database
    .insertInto('admin_visit')
    .values({
      ...{ board_id: board, account_id: accountOf('jonas'), reason: 'security' },
      until: new Date(server.now() + 3_600_000),
    })
    .execute();

  const { status } = await jonas.request('GET', `/api/boards/${board}/document`);

  const { rows } = await sql`
    select last_used_month::text as month from board where id = ${board}
  `.execute(server.database);
  expect([status, rows]).toEqual([200, [{ month }]]);
});

it('VWC-05 AK1: with a notice that nobody uses the board should name the day it goes', async () => {
  const [unused, opened] = [await aylin.createBoard('Unused'), await aylin.createBoard('Opened')];
  await sql`
    update board set unused_notice_at = '2026-12-10T08:00:00Z',
      last_used_month = case when id = ${unused} then date '2024-10-01' else date '2026-12-01' end
    where id in (${unused}, ${opened})
  `.execute(server.database);

  const { boards } = await allBoards(aylin);

  const dates = boards
    .filter(({ id }) => [unused, opened].includes(id))
    .map(({ name, discardAt }) => [name, discardAt]);
  expect(Object.fromEntries(dates)).toEqual({
    Unused: '2027-03-10T08:00:00.000Z',
    Opened: undefined,
  });
});

it('BRD-01 AK2: with a personal board shared by name and link should count the others once', async () => {
  const board = await aylin.createBoard('Counted');
  await aylin.share(board, accountOf('jonas'), 'view');
  await aylin.share(board, accountOf('mira'), 'none');
  const { token } = await createLink(aylin, board);
  await Promise.all([acceptLink(jonas, token), joinedGuest(server.url, token)]);

  const { boards } = await allBoards(aylin);

  expect(boards.find(({ id }) => id === board)?.sharedWith).toBe(2);
});

it('BRD-01 AK2: with a guest of the organisation should not tell how many others there are', async () => {
  const lotte = await server.signIn('lotte');
  const board = await aylin.createBoard('Uncounted');
  await aylin.share(board, accountOf('lotte'), 'view');

  const { boards } = await allBoards(lotte);

  expect(boards.find(({ id }) => id === board)).not.toHaveProperty('sharedWith');
});

it('BRD-01 AK1: with a renamed board should call only the one without any content untouched', async () => {
  const [untouched, emptied] = [await aylin.createBoard(), await aylin.createBoard()];
  await aylin.request('PATCH', `/api/boards/${untouched}`, {
    headers: { 'if-match': '"1"' },
    body: { name: 'Renamed' },
  });
  const note = randomUUID();
  const { copy } = await server.app.get(Documents).follow(emptied, () => undefined);
  await copy.submit(accountOf('aylin'), [
    transaction(newNote(note)),
    transaction({ op: 'delete', object: note }),
  ]);

  const { boards } = await allBoards(aylin);

  const listed = new Map(boards.map(({ id, isUntouched }) => [id, isUntouched]));
  expect([listed.get(untouched), listed.get(emptied)]).toEqual([true, false]);
});

it('BRD-01 AK1: with visited boards should list the last visited one first', async () => {
  const emil = await server.signIn('emil');
  const [first, second, never] = [
    await emil.createBoard('First'),
    await emil.createBoard('Second'),
    await emil.createBoard('Never'),
  ];
  await visit(emil, second);
  await visit(emil, first);

  const { boards } = await allBoards(emil);

  const own = boards.filter(({ id }) => [first, second, never].includes(id));
  expect(own.map(({ name }) => name)).toEqual(['First', 'Second', 'Never']);
  expect(boards.slice(0, 2)).toEqual(own.slice(0, 2));
});

it('BRD-01 AK5: with 200 boards should list each exactly once and answer quickly', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  const boards = await repeat(198, (index) => client.createBoard(`Board ${String(index)}`));
  const visited = boards.slice(0, 120);
  await own.database
    .insertInto('board_visit')
    .values(
      visited.map((board, index) => ({
        account_id: accountOf('aylin'),
        board_id: board,
        // Several boards share a time, so that the id has to decide between them.
        visited_at: new Date(Date.UTC(2026, 0, 1, 0, Math.floor(index / 5))),
        view: JSON.stringify(view),
      })),
    )
    .execute();
  const durations: number[] = [];
  for (let round = 0; round < 9; round += 1) {
    const startedAt = performance.now();
    await client.request('GET', '/api/boards');
    durations.push(performance.now() - startedAt);
  }

  const { pages, boards: listed } = await allBoards(client);

  await own.close();
  expect(pages).toBe(2);
  expect(listed).toHaveLength(200);
  expect(new Set(listed.map(({ id }) => id)).size).toBe(200);
  expect(listed.slice(0, 120).every(({ visitedAt }) => visitedAt !== null)).toBe(true);
  expect(durations.toSorted((a, b) => a - b)[4]).toBeLessThan(200);
});

async function summaryOf(client: Client, board: Id): Promise<BoardSummary | undefined> {
  return (await allBoards(client)).boards.find(({ id }) => id === board);
}

it('BRD-04: with a favourite should mark it for this person only', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');

  const { status } = await jonas.request('PUT', `/api/boards/${board}/favorite`);

  expect(status).toBe(204);
  expect(await summaryOf(jonas, board)).toMatchObject({ isFavorite: true, right: 'view' });
  expect(await summaryOf(aylin, board)).toMatchObject({ isFavorite: false, right: 'full' });
});

it('BRD-08 AK1: with a favourite should also tell the board itself, for this person only', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');
  await jonas.request('PUT', `/api/boards/${board}/favorite`);

  const [his, hers] = await Promise.all(
    [jonas, aylin].map((client) => client.get(`/api/boards/${board}`, boardDetailsSchema)),
  );

  expect([his?.isFavorite, hers?.isFavorite]).toEqual([true, false]);
});

it('BRD-04: with a favourite taken back twice should no longer mark it', async () => {
  const board = await aylin.createBoard();
  const path = `/api/boards/${board}/favorite`;
  await aylin.request('PUT', path);
  await aylin.request('DELETE', path);

  const { status } = await aylin.request('DELETE', path);

  expect(status).toBe(204);
  expect(await summaryOf(aylin, board)).toMatchObject({ isFavorite: false });
});

it('ZUG-10 AK2: with no access should not mark a favourite', async () => {
  const board = await aylin.createBoard();

  const { status } = await jonas.request('PUT', `/api/boards/${board}/favorite`);

  expect(status).toBe(404);
});

it('BRD-10 AK7: with a list that shows nobody should not look for people on its boards', async () => {
  await aylin.createBoard();
  const looking = vi.spyOn(server.app.get(PresentPeople), 'on');
  onTestFinished(() => {
    looking.mockRestore();
  });

  const { items } = await aylin.get('/api/boards?people=none', boardPageSchema);

  expect(items.length).toBeGreaterThan(0);
  expect(looking).toHaveBeenCalledExactlyOnceWith([]);
});
