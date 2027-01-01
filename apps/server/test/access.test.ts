import { randomUUID } from 'node:crypto';
import { keysOf, kinds, type Id } from '@zukumi/model';
import {
  accessListSchema,
  boardDetailsSchema,
  boardPageSchema,
  problemSchema,
} from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import { Documents } from '../src/document/documents.ts';
import { transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { queueBehindLock } from './support/locks.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let mira: Client;
let jonas: Client;
let aylin: Client;
let lotte: Client;

beforeAll(async () => {
  server = await startServer();
  [mira, jonas, aylin, lotte] = await Promise.all([
    server.signIn('mira'),
    server.signIn('jonas'),
    server.signIn('aylin'),
    server.signIn('lotte'),
  ]);
});

afterAll(async () => {
  await server.close();
});

async function boardFor(right: string): Promise<Id> {
  const board = await aylin.createBoard();
  if (right !== 'none') await aylin.share(board, accountOf('jonas'), right);
  return board;
}

const requests = {
  details: ['GET', '', undefined],
  document: ['GET', '/document', undefined],
  preview: ['GET', '/preview', undefined],
  visit: ['PUT', '/visit', { view: { center: { x: 0, y: 0 }, zoom: 1 } }],
  rename: ['PATCH', '', { name: 'New name' }],
  'list access': ['GET', '/access', undefined],
  grant: ['PUT', `/access/${accountOf('emil')}`, { right: 'view' }],
  withdraw: ['DELETE', `/access/${accountOf('jonas')}`, undefined],
} as const;
type RequestName = keyof typeof requests;

async function send(client: Client, name: RequestName, board: Id) {
  const [method, path, body] = requests[name];
  return client.request(method, `/api/boards/${board}${path}`, {
    headers: { 'if-match': '"1"' },
    ...(body !== undefined && { body }),
  });
}

it.each(
  (
    [
      ['details', { view: 200, comment: 200, edit: 200, full: 200 }],
      ['document', { view: 200, comment: 200, edit: 200, full: 200 }],
      ['preview', { view: 200, comment: 200, edit: 200, full: 200 }],
      ['visit', { view: 204, comment: 204, edit: 204, full: 204 }],
      ['rename', { view: 403, comment: 403, edit: 200, full: 200 }],
      ['list access', { view: 403, comment: 403, edit: 403, full: 200 }],
      ['grant', { view: 403, comment: 403, edit: 403, full: 204 }],
      ['withdraw', { view: 403, comment: 403, edit: 403, full: 204 }],
    ] as const
  ).flatMap(([name, statuses]) =>
    Object.entries(statuses).map(([right, status]) => [name, right, status] as const),
  ),
)(
  'ZUG-11 AK1: with the request "%s" and the right "%s" should answer %i',
  async (name, right, status) => {
    const board = await boardFor(right);

    const answer = await send(jonas, name, board);

    expect(answer.status).toBe(status);
  },
);

it.each(keysOf(requests))(
  'ZUG-10 AK2: with the request "%s" and no access should answer as if there was no board',
  async (name) => {
    const board = await boardFor('none');

    const [hidden, missing] = await Promise.all([
      send(jonas, name, board),
      send(jonas, name, randomUUID()),
    ]);

    const withoutRequestId = ({ status, body }: typeof hidden) => ({
      status,
      problem: { ...problemSchema.parse(body), requestId: null },
    });
    expect(hidden.status).toBe(404);
    expect(withoutRequestId(hidden)).toEqual(withoutRequestId(missing));
  },
);

/** The owner puts the figure of somebody on their board. */
async function putFigure(board: Id, person: Id): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const props = { ...kinds.person_figure.defaults(), x: 0, y: 0, order: 'V00000', person };
  await copy.submit(accountOf('aylin'), [
    transaction({ op: 'create', object: randomUUID(), kind: 'person_figure', props }),
  ]);
}

it.each(['view', 'comment'] as const)(
  'WRK-09 AK5: with a figure on the board should still have no more than the right "%s"',
  async (right) => {
    const board = await boardFor(right);
    await putFigure(board, accountOf('jonas'));

    const [details, renamed, granted] = await Promise.all([
      jonas.get(`/api/boards/${board}`, boardDetailsSchema),
      send(jonas, 'rename', board),
      send(jonas, 'grant', board),
    ]);

    expect(details.right).toBe(right);
    expect([renamed.status, granted.status]).toEqual([403, 403]);
  },
);

it('WRK-09 AK5: with the access withdrawn should be shut out although the figure stays', async () => {
  const board = await boardFor('edit');
  await putFigure(board, accountOf('jonas'));
  await send(aylin, 'withdraw', board);

  const [details, document, seen] = await Promise.all([
    send(jonas, 'details', board),
    send(jonas, 'document', board),
    send(aylin, 'document', board),
  ]);

  expect([details.status, document.status]).toEqual([404, 404]);
  expect(JSON.stringify(seen.body)).toContain('person_figure');
});

it('ZUG-10 AK2: with an id that cannot exist should answer as if there was no board', async () => {
  const { status } = await jonas.request('GET', '/api/boards/not-an-id');

  expect(status).toBe(404);
});

it('ZUG-09 AK1: with a personal board should hide it from owner and admin of the organization', async () => {
  const board = await aylin.createBoard();

  const lists = await Promise.all(
    [aylin, mira, jonas].map((client) => client.get('/api/boards', boardPageSchema)),
  );

  expect(lists.map(({ items }) => items.some(({ id }) => id === board))).toEqual([
    true,
    false,
    false,
  ]);
  expect((await mira.request('GET', `/api/boards/${board}`)).status).toBe(404);
  expect((await jonas.request('GET', `/api/boards/${board}`)).status).toBe(404);
});

it('ZUG-09 AK2: with a board shared with one person should show it to that person only', async () => {
  const board = await boardFor('view');

  const lists = await Promise.all(
    [jonas, mira].map((client) => client.get('/api/boards', boardPageSchema)),
  );

  const [withAccess, without] = lists.map(({ items }) => items.some(({ id }) => id === board));
  expect(withAccess).toBe(true);
  expect(without).toBe(false);
});

it('ZUG-09 AK2: with a shared board should list who has access', async () => {
  const board = await boardFor('edit');
  await aylin.share(board, accountOf('emil'), 'view');

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);

  expect(entries.map(({ person, right }) => [person.name, right])).toEqual([
    ['Aylin Torun', 'full'],
    ['Emil Brandstetter', 'view'],
    ['Jonas Perlich', 'edit'],
  ]);
});

it('with a second entry for the same person should replace the first one', async () => {
  const board = await boardFor('edit');
  await aylin.share(board, accountOf('jonas'), 'view');

  const { right } = await jonas.get(`/api/boards/${board}`, boardDetailsSchema);

  expect(right).toBe('view');
});

it('with a guest should give at most the right to edit and say so', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('lotte'), 'full');

  const { right } = await lotte.get(`/api/boards/${board}`, boardDetailsSchema);
  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);

  expect(right).toBe('edit');
  expect(entries.find(({ person }) => person.id === accountOf('lotte'))?.right).toBe('edit');
});

it('with the access withdrawn should hide the board at once', async () => {
  const board = await boardFor('edit');
  await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);

  const { status } = await jonas.request('GET', `/api/boards/${board}`);

  expect(status).toBe(404);
});

it.each([
  ['give it back to themselves', 'PUT', `/access/${accountOf('jonas')}`, { right: 'full' }],
  ['give access to somebody else', 'PUT', `/access/${accountOf('emil')}`, { right: 'full' }],
  ['take the access of somebody else', 'DELETE', `/access/${accountOf('mira')}`, undefined],
  ['rename the board', 'PATCH', '', { name: 'Taken over' }],
] as const)(
  'ZUG-10 AK3: with the right withdrawn at the same moment should not let anybody %s',
  async (_case, method, path, body) => {
    const board = await boardFor('full');
    await aylin.share(board, accountOf('mira'), 'view');
    const read = () => aylin.get(`/api/boards/${board}/access`, accessListSchema);

    const [withdrawn, late] = await queueBehindLock(server.database, board, [
      () => aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`),
      () =>
        jonas.request(method, `/api/boards/${board}${path}`, {
          headers: { 'if-match': '"1"' },
          ...(body !== undefined && { body }),
        }),
    ]);

    const { entries } = await read();
    const { name } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
    expect(withdrawn?.status).toBe(204);
    expect(late?.status).toBe(404);
    expect(entries.map(({ person, right }) => [person.id, right])).toEqual([
      [accountOf('aylin'), 'full'],
      [accountOf('mira'), 'view'],
    ]);
    expect(name).toBe('Test board');
  },
);

it.each([
  ['an account that does not exist', randomUUID(), { right: 'view' }, 404],
  ['the owner', accountOf('aylin'), { right: 'view' }, 400],
  ['an unknown right', accountOf('jonas'), { right: 'admin' }, 400],
])('with an entry for %s should refuse it', async (_case, account, body, status) => {
  const board = await aylin.createBoard();

  const answer = await aylin.request('PUT', `/api/boards/${board}/access/${account}`, { body });

  expect(answer.status).toBe(status);
});

it('ZUG-10 AK1: with an entry for no right at all should ban the person', async () => {
  const board = await boardFor('edit');

  const { status } = await aylin.request(
    'PUT',
    `/api/boards/${board}/access/${accountOf('jonas')}`,
    { body: { right: 'none' } },
  );

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(status).toBe(204);
  expect(entries.find(({ person }) => person.id === accountOf('jonas'))).toMatchObject({
    right: 'none',
    entry: 'none',
  });
  expect((await jonas.request('GET', `/api/boards/${board}`)).status).toBe(404);
});

it('ZUG-10 AK4: with a personal board should refuse a default for members, because it has none', async () => {
  const board = await aylin.createBoard();

  const { status, body } = await aylin.request('PATCH', `/api/boards/${board}/access`, {
    body: { memberDefault: 'edit' },
  });

  const { memberDefault } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(status).toBe(400);
  expect(problemSchema.parse(body).code).toBe('invalid_request');
  expect(memberDefault).toBeNull();
});

it('with nobody to withdraw the access from should say so', async () => {
  const board = await aylin.createBoard();

  const { status } = await aylin.request(
    'DELETE',
    `/api/boards/${board}/access/${accountOf('jonas')}`,
  );

  expect(status).toBe(404);
});

it('ZUG-10 AK3: with tens of thousands of people asked about should tell the right of each', async () => {
  const board = await boardFor('comment');
  const strangers = Array.from({ length: 33_000 }, () => randomUUID());

  const rights = await server.app
    .get(BoardAccess)
    .rightsOf(board, [...strangers, accountOf('jonas')]);

  expect(rights.size).toBe(33_001);
  expect(rights.get(accountOf('jonas'))?.right).toBe('comment');
});
