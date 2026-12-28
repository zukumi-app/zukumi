import { randomUUID } from 'node:crypto';
import { idSchema, type Id } from '@zukumi/model';
import { boardPageSchema, type BoardSummary } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import type { Client } from './support/client.ts';
import { fillOrganization } from './support/many-boards.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;
let jonas: Client;
/** Owner of the organization. */
let mira: Client;
/** Guest of the organization. */
let lotte: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas, mira, lotte] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('mira'),
    server.signIn('lotte'),
  ]);
});

afterAll(async () => {
  await server.close();
});

/** What every answer to something new has. */
const createdSchema = z.object({ id: idSchema });

const listPath = (wanted: Readonly<Record<string, string>>): string =>
  `/api/boards?${new URLSearchParams(wanted).toString()}`;

/** Everything the list offers, page by page. */
async function listed(
  client: Client,
  wanted: Readonly<Record<string, string>>,
): Promise<{ pages: number; boards: BoardSummary[] }> {
  const boards: BoardSummary[] = [];
  let pages = 0;
  let next: string | null = null;
  do {
    const page: { items: BoardSummary[]; next: string | null } = await client.get(
      listPath({ ...wanted, ...(next !== null && { cursor: next }) }),
      boardPageSchema,
    );
    boards.push(...page.items);
    pages += 1;
    next = page.next;
  } while (next !== null);
  return { pages, boards };
}

async function namesIn(
  client: Client,
  wanted: Readonly<Record<string, string>>,
): Promise<string[]> {
  return (await listed(client, wanted)).boards.map(({ name }) => name);
}

async function createIn(client: Client, team: Id, project: Id | null, name: string): Promise<void> {
  const { status } = await client.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name, language: 'en', place: { type: 'team', team, project } },
  });
  if (status !== 201) throw new Error(`Creating a board failed with ${String(status)}`);
}

async function createTeam(client: Client): Promise<Id> {
  const { body } = await client.request('POST', '/api/teams', {
    body: { name: 'Garden', color: 'ocean', sign: 'leaf' },
  });
  return createdSchema.parse(body).id;
}

async function createProject(client: Client, team: Id): Promise<Id> {
  const { body } = await client.request('POST', `/api/teams/${team}/projects`, {
    body: { name: 'Spring' },
  });
  return createdSchema.parse(body).id;
}

it('BRD-10 AK2: with a part of a name should find it without case and accents', async () => {
  await aylin.createBoard('Crème for the CAFÉ corner');

  const names = await namesIn(aylin, { text: 'cafe' });

  expect(names).toEqual(['Crème for the CAFÉ corner']);
});

it('BRD-10 AK2: with a text that is only on the board should not find the board', async () => {
  const board = await aylin.createBoard('Shelf plan');
  await server.database
    .insertInto('board_text')
    .values({
      board_id: board,
      source: 'object',
      source_id: randomUUID(),
      object_id: null,
      text: 'Wheelbarrow',
      folded: 'wheelbarrow',
    })
    .execute();

  expect(await namesIn(aylin, { text: 'wheelbarrow' })).toEqual([]);
});

it('BRD-10 AK2: with signs that mean something to the database should take them literally', async () => {
  await aylin.createBoard('Rebate 100% sure');
  await aylin.createBoard('Rebate 100 times');

  expect(await namesIn(aylin, { text: '100%' })).toEqual(['Rebate 100% sure']);
});

it('BRD-10 AK2: with a team or project open should filter only there', async () => {
  const team = await createTeam(aylin);
  const project = await createProject(aylin, team);
  await createIn(aylin, team, project, 'Tomato beds');
  await createIn(aylin, team, null, 'Tomato market');
  await aylin.createBoard('Tomato soup');

  const [inTeam, inProject] = await Promise.all([
    namesIn(aylin, { text: 'tomato', team, sort: 'name' }),
    namesIn(aylin, { text: 'tomato', project, sort: 'name' }),
  ]);

  expect(inTeam).toEqual(['Tomato beds', 'Tomato market']);
  expect(inProject).toEqual(['Tomato beds']);
});

it('SPR-05 AK2: with names as order should sort umlauts and numbers as a reader expects', async () => {
  for (const name of ['Order 10', 'Order 9', 'Örder 1', 'order 2']) await aylin.createBoard(name);

  const names = await namesIn(aylin, { text: 'order', sort: 'name' });

  expect(names).toEqual(['Örder 1', 'order 2', 'Order 9', 'Order 10']);
});

it.each([
  ['favorites', ['Mine and marked', 'Theirs and marked']],
  ['own', ['Mine', 'Mine and marked']],
  ['shared', ['Theirs', 'Theirs and marked']],
  ['all', ['Mine', 'Mine and marked', 'Theirs', 'Theirs and marked', 'Together']],
])('BRD-01: with "%s" asked for should list only those', async (show, expected) => {
  const own = await startServer();
  const [emil, other] = [await own.signIn('emil'), await own.signIn('jonas')];
  await own.database.deleteFrom('board').execute();
  await emil.createBoard('Mine');
  await createIn(emil, await createTeam(emil), null, 'Together');
  const marked = await emil.createBoard('Mine and marked');
  const [theirs, theirsMarked] = [
    await other.createBoard('Theirs'),
    await other.createBoard('Theirs and marked'),
  ];
  for (const board of [theirs, theirsMarked]) {
    await other.share(board, accountOf('emil'), 'view');
  }
  for (const board of [marked, theirsMarked]) {
    await emil.request('PUT', `/api/boards/${board}/favorite`);
  }

  const names = await namesIn(emil, { show, sort: 'name' });

  await own.close();
  expect(names).toEqual(expected);
});

it.each([
  ['nothing else', {}],
  ['their own boards', { show: 'own' }],
  ['the boards shared with them', { show: 'shared' }],
  ['their favourites', { show: 'favorites' }],
  ['the order by name', { sort: 'name' }],
  ['a position made up right before them', { sort: 'name', cursor: 'before' }],
])(
  'BRD-10 AK5: with a filter that matches boards of others and %s should answer as if there were none',
  async (_, more) => {
    const team = await createTeam(aylin);
    await createIn(aylin, team, null, 'Secret surprise in the team');
    const id = await aylin.createBoard('Secret surprise of my own');
    const before = Buffer.from(JSON.stringify({ id, name: 'Secret' })).toString('base64url');
    const wanted = { text: 'surprise', ...more, ...('cursor' in more && { cursor: before }) };

    // The administration would have to give a reason first, and a guest has not been invited.
    const answers = await Promise.all(
      [jonas, mira, lotte].map((client) => client.request('GET', listPath(wanted))),
    );

    expect(answers.map(({ body }) => body)).toEqual(
      Array.from({ length: 3 }, () => ({ items: [], next: null })),
    );
  },
);

it('BRD-10 AK5: with a team of others asked for should list nothing of it', async () => {
  const team = await createTeam(aylin);
  await createIn(aylin, team, null, 'Closed circle');

  expect(await namesIn(jonas, { team, sort: 'name' })).toEqual([]);
});

it.each([
  ['a filter nobody knows', { show: 'everything' }],
  ['an order nobody knows', { sort: 'size' }],
  ['an empty text', { text: ' ' }],
  ['a text that is too long', { text: 'x'.repeat(201) }],
])('with %s should refuse the request', async (_, wanted) => {
  const { status } = await aylin.request('GET', listPath(wanted));

  expect(status).toBe(400);
});

it.each([
  ['name', { visitedAt: null }],
  ['visited', { name: 'Plan 7' }],
  ['name', { name: 'Plan \u0000' }],
])(
  'with the order "%s" and a position that does not belong to it should refuse the request',
  async (sort, position) => {
    const id = randomUUID();
    const cursor = Buffer.from(JSON.stringify({ id, ...position })).toString('base64url');

    const { status } = await aylin.request('GET', listPath({ sort, cursor }));

    expect(status).toBe(400);
  },
);

it('BRD-01 AK5, BRD-10 AK3: with 1,500 boards in 15 teams should list each once in both orders and answer quickly', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  await own.database.deleteFrom('board').execute();
  await fillOrganization(own.database, accountOf('aylin'), {
    teams: 15,
    own: 1_500,
    others: 1_000,
  });
  const durations: number[] = [];
  for (let round = 0; round < 9; round += 1) {
    const startedAt = performance.now();
    await client.request('GET', listPath({ sort: 'name' }));
    durations.push(performance.now() - startedAt);
  }

  const byName = await listed(client, { sort: 'name' });
  const byVisit = await listed(client, { sort: 'visited' });

  const { rows } = await sql<{ name: string }>`
    select name from board join team_member on team_member.team_id = board.team_id
      where account_id = ${accountOf('aylin')} order by name collate name_order, board.id
  `.execute(own.database);
  await own.close();
  expect([byName.pages, byVisit.pages]).toEqual([15, 15]);
  expect(byName.boards.map(({ name }) => name)).toEqual(rows.map(({ name }) => name));
  expect(new Set(byVisit.boards.map(({ id }) => id)).size).toBe(1_500);
  expect(durations.toSorted((a, b) => a - b)[4]).toBeLessThan(300);
});

it('BRD-01 AK5: with 5,000 boards should answer quickly for every order, filter and position', async () => {
  const own = await startServer();
  const client = await own.signIn('aylin');
  await own.database.deleteFrom('board').execute();
  await fillOrganization(own.database, accountOf('aylin'), {
    teams: 15,
    own: 5_000,
    others: 1_000,
  });
  const middle = await own.database
    .selectFrom('board')
    .select(['id', 'name'])
    .where('name', '=', 'Plan 2500')
    .executeTakeFirstOrThrow();
  const position = { id: middle.id, name: middle.name };
  const cursor = Buffer.from(JSON.stringify(position)).toString('base64url');
  const medians: number[] = [];
  const asked: readonly Readonly<Record<string, string>>[] = [
    { sort: 'visited' },
    { sort: 'name' },
    { sort: 'name', cursor },
    { sort: 'name', text: 'plan 49' },
  ];
  for (const wanted of asked) {
    const durations: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      const startedAt = performance.now();
      const { status } = await client.request('GET', listPath(wanted));
      durations.push(performance.now() - startedAt);
      expect(status).toBe(200);
    }
    medians.push(durations.toSorted((a, b) => a - b)[2] ?? Infinity);
  }

  await own.close();
  expect(Math.max(...medians)).toBeLessThan(300);
});
