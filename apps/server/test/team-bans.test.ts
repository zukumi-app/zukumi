import { randomUUID } from 'node:crypto';
import { idSchema, type Id } from '@zukumi/model';
import {
  boardDetailsSchema,
  boardPageSchema,
  boardPeopleSchema,
  foundBoardSchema,
  meSchema,
  peopleOnBoardSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { z } from 'zod';
import { Documents } from '../src/document/documents.ts';
import { frame } from './support/board-requests.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { acceptLink, createLink, dayMs, inTime, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';
import { saying, startThread } from './support/talk.ts';

const minute = 60_000;
let server: TestServer;
/** Owner of the organization, in no team. */
let mira: Client;
/** Owner of the team. */
let aylin: Client;
/** Member of the team. */
let emil: Client;
/** Guest of the organization. */
let lotte: Client;
let team: Id;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin, emil, lotte] = await Promise.all([
    server.signIn('mira'),
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('lotte'),
  ]);
  team = await ask(aylin, 'POST', '/api/teams', { name: 'Club', color: 'ocean', sign: 'leaf' });
  await ask(aylin, 'PUT', memberPath('emil'), { role: 'member' });
});

afterEach(async () => {
  await server.close();
});

/** Sends a request and expects it to work. Returns the id in the answer, if there is one. */
async function ask(client: Client, method: string, path: string, body?: unknown): Promise<Id> {
  const answer = await client.request(method, path, { body });
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${String(answer.status)}`);
  const made = z.object({ id: idSchema }).safeParse(answer.body);
  return made.success ? made.data.id : '';
}

function memberPath(person: Person): string {
  return `/api/teams/${team}/members/${accountOf(person)}`;
}

const isSuccess = (status: number): boolean => status >= 200 && status < 300;

const createProject = (): Promise<Id> =>
  ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });

async function createBoard(project: Id | null = null): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project } },
  });
  return boardDetailsSchema.parse(body).id;
}

async function rightOf(client: Client, board: Id): Promise<string> {
  const { status, body } = await client.request('GET', `/api/boards/${board}`);
  return status === 200 ? boardDetailsSchema.parse(body).right : String(status);
}

it.each(['none', 'view'])(
  'ZUG-10 AK1: with the entry %s at a project should not let a member delete the project to lose it',
  async (right) => {
    const project = await createProject();
    const board = await createBoard(project);
    await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('emil')}`, { right });
    const before = await rightOf(emil, board);

    const { status } = await emil.request('DELETE', `/api/projects/${project}`);

    expect(status).toBe(403);
    expect(await rightOf(emil, board)).toBe(before);
  },
);

it.each([
  ['a member of the team', 'emil', 'member', 403],
  ['a guest in the team', 'lotte', 'guest', 403],
  ['an administrator of the team', 'emil', 'admin', 204],
  ['an owner of the team', 'emil', 'owner', 204],
  ['an administrator of the organization', 'jonas', null, 204],
  ['an owner of the organization', 'mira', null, 204],
] as const)(
  'ZUG-08 AK3: with %s should decide whether they may delete a project',
  async (...[, person, role, expected]) => {
    const project = await createProject();
    if (role !== null) await ask(aylin, 'PUT', memberPath(person), { role });
    const client = await server.signIn(person);

    const { status } = await client.request('DELETE', `/api/projects/${project}`);

    expect(status).toBe(expected);
  },
);

it.each(['the board', 'the project'])(
  'ZUG-10 AK1, ZUG-07 AK4: with a ban at %s should not lift it by leaving the team and using a link',
  async (place) => {
    const project = await createProject();
    const board = await createBoard(project);
    const { token } = await createLink(aylin, board, 'edit');
    await acceptLink(emil, token);
    const path = place === 'the board' ? `boards/${board}` : `projects/${project}`;
    await ask(aylin, 'PUT', `/api/${path}/access/${accountOf('emil')}`, { right: 'none' });

    await ask(emil, 'DELETE', memberPath('emil'));

    expect(await rightOf(emil, board)).toBe('404');
  },
);

it('ZUG-12 AK3: with "no access" for somebody who came by a link should close the board, and open it when undone', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'comment');
  await acceptLink(emil, token);
  const path = `/api/boards/${board}/access/${accountOf('emil')}`;
  const byLink = await rightOf(emil, board);

  await ask(aylin, 'PUT', path, { right: 'none' });
  const banned = await rightOf(emil, board);
  await ask(aylin, 'DELETE', path);

  expect([byLink, banned, await rightOf(emil, board)]).toEqual(['comment', '404', 'comment']);
});

it('OBJ-09: with a board of a team should offer its members to be assigned, but nobody banned', async () => {
  await ask(aylin, 'PUT', memberPath('jonas'), { role: 'member' });
  const board = await createBoard();
  await ask(aylin, 'PUT', `/api/boards/${board}/access/${accountOf('emil')}`, { right: 'none' });

  const { people } = await aylin.get(`/api/boards/${board}/people`, boardPeopleSchema);

  expect(people.map(({ name }) => name)).toEqual(['Aylin Torun', 'Jonas Perlich']);
});

it('OBJ-09: with a banned person who has written a note should still name them, but not offer them', async () => {
  const board = await createBoard();
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.submit(accountOf('emil'), [transaction(newNote(randomUUID()))]);
  leave();
  await ask(aylin, 'PUT', `/api/boards/${board}/access/${accountOf('emil')}`, { right: 'none' });

  const { people, assignable } = await aylin.get(
    `/api/boards/${board}/people`,
    peopleOnBoardSchema,
  );

  expect(people.map(({ name }) => name)).toEqual(['Aylin Torun', 'Emil Brandstetter']);
  expect(assignable).toEqual([accountOf('aylin')]);
});

it('ZUG-07 AK4: with a guest of the organization should let them see what ends and leave', async () => {
  await ask(aylin, 'PUT', memberPath('lotte'), { role: 'guest' });
  const before = await lotte.request('GET', `${memberPath('lotte')}/leaving`);

  const { status } = await lotte.request('DELETE', memberPath('lotte'));

  expect([before.status, status]).toEqual([200, 204]);
});

it('ZUG-04: with a link to a board of a team should name the creator, or an owner of the team', async () => {
  const board = await createBoard();
  await ask(aylin, 'PUT', `/api/boards/${board}/access/${accountOf('emil')}`, { right: 'full' });
  const { token } = await createLink(emil, board, 'view');
  const look = async () =>
    (await aylin.request('POST', '/api/invitations', { body: { token } })).body;
  const before = await look();

  await ask(mira, 'PUT', `/api/organization/accounts/${accountOf('emil')}/block`);

  expect([before, await look()]).toMatchObject([
    { state: 'open', invitedBy: 'Emil Brandstetter' },
    { state: 'open', invitedBy: 'Aylin Torun' },
  ]);
});

it('ZUG-06 AK2: with a guest of the organization should not tell who is in the team', async () => {
  await ask(aylin, 'PUT', memberPath('lotte'), { role: 'guest' });

  const answers = await Promise.all(
    ['', '/members', '/projects'].map((rest) => lotte.request('GET', `/api/teams/${team}${rest}`)),
  );

  expect(answers.map(({ status }) => status)).toEqual([200, 403, 403]);
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration keep the board', async () => {
  const board = await createBoard();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });

  const { status } = await mira.request('PUT', `/api/boards/${board}/place`, {
    body: { type: 'personal' },
  });

  server.advanceTime(61 * minute);
  const { body } = await mira.request('GET', `/api/boards/${board}`);
  expect(status).toBe(403);
  expect(body).toMatchObject({ right: 'none', needsReason: true });
  expect(await rightOf(aylin, board)).toBe('full');
});

it('ZUG-10 AK5: with a reason for an hour should let the administration look, but not copy', async () => {
  const board = await createBoard();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });
  const looked = await mira.request('GET', `/api/boards/${board}/document`);
  const copy = (client: Client) =>
    client.request('POST', `/api/boards/${board}/copies`, {
      headers: { 'idempotency-key': randomUUID() },
      body: { name: 'Copy', withVoteResults: false },
    });

  const answers = [await copy(mira), await copy(emil)];

  expect(looked.status).toBe(200);
  expect(answers.map(({ status }) => status)).toEqual([403, 201]);
});

it.each([
  ['create a link', 'POST', '/links', { right: 'view', expiresAt: inTime(dayMs) }],
  ['give somebody access', 'PUT', `/access/${accountOf('lotte')}`, { right: 'view' }],
  ['take the access of somebody', 'DELETE', `/access/${accountOf('emil')}`, undefined],
  ['change what the team may do', 'PATCH', '/access', { memberDefault: 'view' }],
  ['change the settings', 'PATCH', '', { name: 'Taken over' }],
  ['delete the board', 'POST', '/trash', undefined],
] as const)(
  'ZUG-10 AK5: with a reason for an hour should not let the administration %s',
  async (...[, method, path, body]) => {
    const board = await createBoard();
    await ask(aylin, 'PUT', `/api/boards/${board}/access/${accountOf('emil')}`, { right: 'edit' });
    await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });
    const send = async (client: Client) => {
      const headers = { 'if-match': '"1"' };
      const options = { headers, ...(body !== undefined && { body }) };
      return (await client.request(method, `/api/boards/${board}${path}`, options)).status;
    };

    const refused = await send(mira);

    // The same request works for an owner of the team.
    expect([refused, await send(aylin)]).toEqual([403, expect.toSatisfy(isSuccess)]);
  },
);

it('ZUG-10 AK5: with a reason for an hour should not let the administration remove a guest', async () => {
  const board = await createBoard();
  const { token } = await createLink(aylin, board, 'view');
  const guest = await joinedGuest(server.url, token);
  const { person } = await guest.get('/api/me', meSchema);
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });

  const { status } = await mira.request('DELETE', `/api/boards/${board}/guests/${person.id}`);

  expect([status, await rightOf(guest, board)]).toEqual([403, 'view']);
});

it('ZUG-10 AK5: with the administration outside should show who has access before and after a reason', async () => {
  const board = await createBoard();
  const list = async () => (await mira.request('GET', `/api/boards/${board}/access`)).status;
  const before = await list();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });

  const during = await list();

  expect([before, during]).toEqual([200, 200]);
});

it('ZUG-10 AK5: with a reason for an hour should give the right to edit and say that it is a visit', async () => {
  const board = await createBoard();
  const before = await mira.get(`/api/boards/${board}`, foundBoardSchema);
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });

  const during = await mira.get(`/api/boards/${board}`, boardDetailsSchema);

  const { items } = await mira.get('/api/boards', boardPageSchema);
  expect([before, during]).toMatchObject([
    { right: 'none', needsReason: true },
    { right: 'edit', needsReason: false, isVisit: true },
  ]);
  expect(items.find(({ id }) => id === board)).toMatchObject({ right: 'edit', isVisit: true });
});

it('ZUG-10 AK5: with the administration in the team should keep full access, also after a reason', async () => {
  const board = await createBoard();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });
  await ask(aylin, 'PUT', memberPath('mira'), { role: 'member' });

  const { status } = await mira.request('POST', `/api/boards/${board}/links`, {
    body: { right: 'view', expiresAt: inTime(dayMs) },
  });

  const details = await mira.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(status).toBe(201);
  expect(details).toMatchObject({ right: 'full', isVisit: false });
});

it('OBJ-09: with the right to view should not tell which authors have lost their access', async () => {
  const board = await createBoard();
  await ask(aylin, 'PUT', `/api/boards/${board}/access/${accountOf('emil')}`, { right: 'view' });

  const [forOwner, forViewer] = await Promise.all(
    [aylin, emil].map((client) => client.get(`/api/boards/${board}/people`, peopleOnBoardSchema)),
  );

  expect(forOwner?.assignable).not.toEqual([]);
  expect(forViewer?.assignable).toEqual([]);
});

/** Uses everything that is only kept about the person and never shown to others. */
async function lookAround(board: Id): Promise<number[]> {
  const { id: thread } = await startThread(aylin, board, saying('Agreed'));
  const { frame: id } = await frame({ server, board });
  const view = { center: { x: 0, y: 0 }, zoom: 1 };
  const requests = [
    ['/favorite', undefined],
    ['/visit', { view }],
    [`/comments/${thread}/read`, { until: new Date().toISOString() }],
    [`/workshop/presenter-notes/${id}`, { text: 'Smile' }],
  ] as const;
  const statuses: number[] = [];
  for (const [path, body] of requests) {
    const answer = await mira.request('PUT', `/api/boards/${board}${path}`, { body });
    statuses.push(answer.status);
  }
  return statuses;
}

/** How much is kept about the administration: favourites, visits, read marks and private notes. */
async function tracesOfMira(): Promise<number[]> {
  const mine = accountOf('mira');
  const { rows } = await sql<{ count: number }>`
    select count(*)::int from favorite where account_id = ${mine}
    union all select count(*)::int from board_visit where account_id = ${mine}
    union all select count(*)::int from comment_read where person_id = ${mine}
    union all select count(*)::int from presenter_note where person_id = ${mine}
  `.execute(server.database);
  return rows.map(({ count }) => count);
}

it('ZUG-10 AK5: with nothing but a reason should keep nothing about the administration after the hour', async () => {
  const board = await createBoard();
  const before = await tracesOfMira();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });

  const statuses = await lookAround(board);

  server.advanceTime(61 * minute);
  expect(statuses).toEqual([403, 204, 204, 403]);
  expect(await tracesOfMira()).toEqual(before);
});

it('ZUG-10 AK5: with access of their own besides the reason should keep everything', async () => {
  const board = await createBoard();
  const before = await tracesOfMira();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });
  await ask(aylin, 'PUT', memberPath('mira'), { role: 'member' });

  const statuses = await lookAround(board);

  server.advanceTime(61 * minute);
  expect(statuses).toEqual([204, 204, 204, 204]);
  expect(await tracesOfMira()).toEqual(before.map((count) => count + 1));
});

it('ZUG-10 AK5: with the hour of a reason over should close the open board', async () => {
  const board = await createBoard();
  await ask(mira, 'POST', `/api/boards/${board}/reason`, { reason: 'security' });
  const connection = await LiveConnection.join(mira, board);

  server.advanceTime(61 * minute);

  const { reason } = await connection.next('bye');
  expect(reason).toBe('no_access');
});

it('ZUG-10 AK5: with a link but no reason should not list the board for the administration', async () => {
  const board = await createBoard();
  const { token } = await createLink(aylin, board, 'view');
  await acceptLink(mira, token);
  await acceptLink(emil, token);

  const lists = await Promise.all(
    [emil, mira].map((client) => client.get('/api/boards', boardPageSchema)),
  );

  expect(lists.map(({ items }) => items.some(({ id }) => id === board))).toEqual([true, false]);
});
