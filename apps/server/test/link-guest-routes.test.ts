import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Id } from '@zukumi/model';
import { problemSchema, templateOffersSchema, templatePreviewSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { isOpenToLinkGuests, linkGuestRoutes } from '../src/identity/link-guest-routes.ts';
import { boardRequests, isBoardRoute, send, type BoardRequest } from './support/board-requests.ts';
import type { Client } from './support/client.ts';
import { Club } from './support/club.ts';
import { codeOf, createLink, joinedGuest } from './support/guests.ts';
import { startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let club: Club;
let guest: Client;
let foreignBoard: Id;

beforeAll(async () => {
  server = await startServer();
  club = await Club.found(server);
  const { token } = await createLink(club.owner, await club.createBoard(), 'edit');
  guest = await joinedGuest(server.url, token);
  foreignBoard = await club.createBoard();
});

afterAll(async () => {
  await server.close();
});

/** The routes as the server registers them, whatever module they come from. */
async function registeredRoutes(): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), 'zukumi-routes-'));
  await writeFile(join(directory, '200.html'), '<html></html>');
  const app = await createApp({
    databaseUrl: server.databaseUrl,
    busUrl: inject('busUrl'),
    publicOrigin: new URL('http://127.0.0.1'),
    requestsPerMinute: 300,
    settingsKey: Buffer.alloc(32),
    mediaDirectory: directory,
    webRoot: pathToFileURL(`${directory}/`),
  });
  app.useLogger(false);
  const routes = new Set(['GET /*']);
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRoute', ({ method, url }) => {
      for (const each of [method].flat()) if (each !== 'HEAD') routes.add(`${each} ${url}`);
    });
  await app.init();
  await app.close();
  await rm(directory, { recursive: true });
  return [...routes].toSorted();
}

/** What guests without an account must not reach. Kept apart from the table of the server on purpose. */
const closedToGuests = [
  'POST /auth/logout-all',
  'GET /api/accounts',
  'GET /api/accounts/:account/picture/:picture',
  'GET /api/boards',
  'POST /api/boards',
  'GET /api/boards/:board/access',
  'PUT /api/boards/:board/access/:account',
  'DELETE /api/boards/:board/access/:account',
  'DELETE /api/boards/:board/versions/:version',
  'POST /api/boards/:board/deleted/erase',
  'GET /api/trash',
  'GET /api/boards/:board/dates',
  'GET /api/boards/:board/events',
  'GET /api/boards/:board/objects/:object/info',
  'PUT /api/boards/:board/favorite',
  'DELETE /api/boards/:board/favorite',
  'POST /api/boards/:board/copies',
  'POST /api/boards/:board/trash',
  'DELETE /api/boards/:board/trash',
  'POST /api/boards/:board/erase',
  'GET /api/boards/:board/links',
  'POST /api/boards/:board/links',
  'PUT /api/boards/:board/links/:link',
  'DELETE /api/boards/:board/links/:link',
  'POST /api/boards/:board/links/:link/replace',
  'GET /api/me/data',
  'GET /api/organization',
  'PATCH /api/organization',
  'GET /api/organization/accounts',
  'PATCH /api/organization/accounts/:account',
  'PUT /api/organization/accounts/:account/block',
  'DELETE /api/organization/accounts/:account/block',
  'POST /api/organization/accounts/:account/deletion',
  'DELETE /api/organization/accounts/:account/deletion',
  'GET /api/organization/accounts/:account/belongings',
  'DELETE /api/organization/accounts/:account/links',
  'POST /api/organization/accounts/:account/handover',
  'POST /api/organization/domains-check',
  'GET /api/organization/accounts/:account/data',
  'GET /api/organization/audit',
  'GET /api/organization/usage',
  'GET /api/search',
  'GET /api/teams',
  'POST /api/teams',
  'GET /api/teams/:team',
  'PATCH /api/teams/:team',
  'DELETE /api/teams/:team',
  'PUT /api/teams/:team/logo',
  'DELETE /api/teams/:team/logo',
  'GET /api/teams/:team/members',
  'PUT /api/teams/:team/members/:account',
  'DELETE /api/teams/:team/members/:account',
  'GET /api/teams/:team/members/:account/leaving',
  'GET /api/teams/:team/projects',
  'POST /api/teams/:team/projects',
  'PATCH /api/projects/:project',
  'DELETE /api/projects/:project',
  'GET /api/projects/:project/access',
  'PUT /api/projects/:project/access/:account',
  'DELETE /api/projects/:project/access/:account',
  'PATCH /api/boards/:board/access',
  'POST /api/boards/:board/reason',
  'POST /api/boards/:board/invitations',
  'POST /api/boards/place/preview',
  'POST /api/boards/:board/place/preview',
  'PUT /api/boards/:board/place',
  'GET /api/boards/:board/access-requests',
  'POST /api/access-requests',
  'POST /api/access-requests/:request/answer',
  'GET /api/boards/:board/usage',
  'PUT /api/boards/:board/workshop/facilitators',
  'GET /api/own-templates',
  'POST /api/own-templates',
  'DELETE /api/own-templates/:template',
  'POST /api/boards/:board/own-templates/:template',
];

function routesFor(audience: string): string[] {
  return Object.keys(linkGuestRoutes).filter((route) => linkGuestRoutes[route] === audience);
}

const openBoardRoutes = routesFor('open').filter(isBoardRoute);

/** Requests that work for whoever may send them. */
const openRequests = openBoardRoutes.flatMap((route) => {
  const requests = [boardRequests[route] ?? []].flat();
  if (requests.length === 0) throw new Error(`No request for ${route}`);
  return requests.map((request: BoardRequest) => {
    const { what } = request;
    return [`${route}${what === undefined ? '' : ` (${what})`}`, route, request] as const;
  });
});

function ask(client: Client, route: string, board: Id = randomUUID()) {
  const [method = '', path = ''] = route.split(' ');
  return client.request(
    method,
    path.replace(':board', board).replaceAll(/:\w+/g, () => randomUUID()),
    { ...(method !== 'GET' && { body: {} }) },
  );
}

it('ZUG-06 AK2: with every route of the server should have decided whether guests may use it', async () => {
  const routes = await registeredRoutes();

  // A missing route is a new one. It stays closed to guests until somebody decides otherwise.
  expect(Object.keys(linkGuestRoutes).toSorted()).toEqual(routes);
});

it('ZUG-06 AK2: with a route opened or closed to guests should have the change decided here, too', () => {
  expect(routesFor('closed').toSorted()).toEqual(closedToGuests.toSorted());
});

it.each(closedToGuests)(
  'ZUG-06 AK2, ZUG-13 AK3: with a guest without an account should refuse %s',
  async (route) => {
    const answer = await ask(guest, route);

    expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
  },
);

it.each(openRequests)(
  'ZUG-10 AK2: with a guest asking for a board of others should answer %s as if there was none',
  async (...[, route, request]) => {
    await club.signInAgain();
    const { place, parts } = await club.placeFor('none', request.prepare);

    const answer = await send(guest, route, request, { place, parts });

    const nowhere = { ...place, board: randomUUID() };
    expect(answer).toEqual(await send(guest, route, request, { place: nowhere, parts }));
    expect([answer.status, problemSchema.parse(JSON.parse(answer.body)).code]).toEqual([
      404,
      'not_found',
    ]);
  },
);

it.each(openBoardRoutes)(
  'ZUG-10 AK2: with a guest sending nothing useful should not admit that a board exists: %s',
  async (route) => {
    const answer = await ask(guest, route, foreignBoard);

    // Some routes check the content of the request first, which says nothing about the board.
    expect(['not_found', 'invalid_request', 'unsupported_media_type']).toContain(codeOf(answer));
    const missing = await ask(guest, route);
    expect([answer.status, codeOf(answer)]).toEqual([missing.status, codeOf(missing)]);
  },
);

it('PER-08 AK2: with a guest without an account should accept a report about a problem', async () => {
  const { status } = await guest.request('POST', '/api/problems', {
    body: { requestId: null, browser: 'Firefox 151', version: '1.0.0' },
  });

  expect(status).toBe(204);
});

it('BRD-06 AK1: with a guest without an account should show the templates and all of one', async () => {
  const { templates } = await guest.get('/api/template-offers?language=en', templateOffersSchema);
  const { objects } = await guest.get(
    '/api/template-offers/swot?language=en',
    templatePreviewSchema,
  );

  expect(templates.map(({ key }) => key)).toContain('swot');
  expect(objects.length).toBeGreaterThan(0);
});

it('with a route nobody has decided about should keep guests out', () => {
  expect(isOpenToLinkGuests('GET', '/api/something-new')).toBe(false);
});
