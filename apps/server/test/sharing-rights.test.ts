import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { accessListSchema, meSchema, type LinkRight } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { newNote, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { acceptLink, createLink, dayMs, inTime, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;
let jonas: Client;
let lotte: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas, lotte] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('lotte'),
  ]);
});

afterEach(() => {
  // The limit of requests per person starts over.
  server.advanceTime(60_000);
});

afterAll(async () => {
  await server.close();
});

type Way =
  'a member through a link' | 'a guest account through a link' | 'a guest without an account';
type Right = LinkRight | 'none' | 'full';

interface Situation {
  readonly board: Id;
  /** A link and a guest that somebody could change. */
  readonly link: Id;
  readonly guest: Id;
  readonly client: Client;
}

async function arrive(way: Way, token: string): Promise<Client> {
  if (way === 'a guest without an account') return joinedGuest(server.url, token);
  const client = way === 'a member through a link' ? jonas : lotte;
  await acceptLink(client, token);
  return client;
}

async function boardWithGuest(): Promise<Omit<Situation, 'client'>> {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board, 'view');
  const { person } = await (await joinedGuest(server.url, token)).get('/api/me', meSchema);
  return { board, link: link.id, guest: person.id };
}

async function throughLink(way: Way, right: LinkRight): Promise<Situation> {
  const situation = await boardWithGuest();
  const { token } = await createLink(aylin, situation.board, right);
  return { ...situation, client: await arrive(way, token) };
}

async function throughEntry(right: Right): Promise<Situation> {
  const situation = await boardWithGuest();
  if (right !== 'none') await aylin.share(situation.board, accountOf('jonas'), right);
  return { ...situation, client: jonas };
}

type Request = (situation: Omit<Situation, 'client'>) => readonly [string, string, unknown?];

const requests = {
  details: () => ['GET', ''],
  document: () => ['GET', '/document'],
  preview: () => ['GET', '/preview'],
  visit: () => ['PUT', '/visit', { view: { center: { x: 0, y: 0 }, zoom: 1 } }],
  rename: () => ['PATCH', '', { name: 'New name' }],
  'start view': () => ['PATCH', '', { startView: { center: { x: 0, y: 0 }, zoom: 1 } }],
  'list access': () => ['GET', '/access'],
  grant: () => ['PUT', `/access/${accountOf('emil')}`, { right: 'view' }],
  'list links': () => ['GET', '/links'],
  'create link': () => ['POST', '/links', { right: 'view', expiresAt: inTime(dayMs) }],
  'replace link': ({ link }) => ['POST', `/links/${link}/replace`],
  'revoke link': ({ link }) => ['DELETE', `/links/${link}`],
  'remove guest': ({ guest }) => ['DELETE', `/guests/${guest}`],
} as const satisfies Record<string, Request>;
type RequestName = keyof typeof requests;

function send({ client, ...situation }: Situation, name: RequestName): Promise<Answer> {
  const request: Request = requests[name];
  const [method, path, body] = request(situation);
  return client.request(method, `/api/boards/${situation.board}${path}`, {
    headers: { 'if-match': '"1"' },
    ...(body !== undefined && { body }),
  });
}

/** Answers for the rights to view, comment and edit. */
const forEverybody = [
  ['details', [200, 200, 200]],
  ['document', [200, 200, 200]],
  ['preview', [200, 200, 200]],
  ['visit', [204, 204, 204]],
  ['rename', [403, 403, 200]],
  ['start view', [403, 403, 403]],
  ['list access', [403, 403, 403]],
  ['grant', [403, 403, 403]],
  ['list links', [403, 403, 403]],
  ['create link', [403, 403, 403]],
  ['replace link', [403, 403, 403]],
  ['revoke link', [403, 403, 403]],
] as const;
const linkRights = ['view', 'comment', 'edit'] as const;

it.each(
  (
    [
      ['a member through a link', [...forEverybody, ['remove guest', [403, 403, 204]]]],
      ['a guest account through a link', [...forEverybody, ['remove guest', [403, 403, 403]]]],
      ['a guest without an account', [...forEverybody, ['remove guest', [403, 403, 403]]]],
    ] as const
  ).flatMap(([way, rows]) =>
    rows.flatMap(([name, statuses]) =>
      linkRights.map((right, column) => [way, right, name, statuses[column] ?? 0] as const),
    ),
  ),
)(
  'ZUG-11 AK1: with %s and the right to %s should answer the request "%s" with %i',
  async (way, right, name, status) => {
    const situation = await throughLink(way, right);

    const answer = await send(situation, name);

    expect(answer.status).toBe(status);
  },
);

it.each(
  (
    [
      ['start view', { none: 404, view: 403, comment: 403, edit: 403, full: 200 }],
      ['list links', { none: 404, view: 403, comment: 403, edit: 403, full: 200 }],
      ['create link', { none: 404, view: 403, comment: 403, edit: 403, full: 201 }],
      ['replace link', { none: 404, view: 403, comment: 403, edit: 403, full: 201 }],
      ['revoke link', { none: 404, view: 403, comment: 403, edit: 403, full: 204 }],
      ['remove guest', { none: 404, view: 403, comment: 403, edit: 204, full: 204 }],
    ] as const
  ).flatMap(([name, statuses]) =>
    (['none', 'view', 'comment', 'edit', 'full'] as const).map(
      (right) => [right, name, statuses[right]] as const,
    ),
  ),
)(
  'ZUG-11 AK1, ZFL-02 AK6: with an entry for the right %s should answer the request "%s" with %i',
  async (right, name, status) => {
    const situation = await throughEntry(right);

    const answer = await send(situation, name);

    expect(answer.status).toBe(status);
  },
);

const ways = [
  'a member through a link',
  'a guest account through a link',
  'a guest without an account',
] as const;

it.each(
  ways.flatMap((way) =>
    (
      [
        ['view', { status: 'rejected', reason: 'forbidden' }],
        ['comment', { status: 'rejected', reason: 'forbidden' }],
        ['edit', { status: 'accepted' }],
      ] as const
    ).map(([right, expected]) => [way, right, expected] as const),
  ),
)(
  'ZUG-11 AK1: with %s and the right to %s should treat a change over the WebSocket like the table',
  async (way, right, expected) => {
    const { board, client } = await throughLink(way, right);
    const connection = await LiveConnection.join(client, board);

    connection.send({ type: 'transactions', transactions: [transaction(newNote(randomUUID()))] });

    const { results } = await connection.next('results');
    connection.socket.close();
    expect(results).toMatchObject([expected]);
  },
);

it.each(ways.flatMap((way) => linkRights.map((right) => [way, right] as const)))(
  'ZUG-11 AK1: with %s and the right to %s should show the pointer to others',
  async (way, right) => {
    const { board, client } = await throughLink(way, right);
    const watching = await LiveConnection.join(aylin, board);
    const connection = await LiveConnection.join(client, board);
    const pointer = { x: 12, y: 34 };

    connection.send({
      type: 'presence',
      presence: { pointer, selection: [], writing: null, moving: null },
    });

    // Whoever moves right after arriving is reported once, with the latest position.
    const shown = await watching.until('the pointer', () =>
      watching
        .of('presence')
        .flatMap(({ joined, changed }) => [...joined, ...changed])
        .find(({ presence }) => presence.pointer !== null),
    );
    connection.socket.close();
    watching.socket.close();
    expect(shown.presence.pointer).toEqual(pointer);
  },
);

it('ZUG-12 AK3: with an entry and a link that allow the same should tell what the link allows and keep it', async () => {
  const board = await aylin.createBoard();
  const { token } = await createLink(aylin, board, 'edit');
  await acceptLink(jonas, token);
  const listed = async () => {
    const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
    return entries.find(({ person }) => person.id === accountOf('jonas'));
  };
  await aylin.share(board, accountOf('jonas'), 'edit');
  const before = await listed();

  await aylin.share(board, accountOf('jonas'), 'view');

  expect(before).toMatchObject({ right: 'edit', source: 'board_entry', linkRight: 'edit' });
  expect(await listed()).toMatchObject({
    right: 'edit',
    source: 'link',
    entry: 'view',
    linkRight: 'edit',
  });
});
