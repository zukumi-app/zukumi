import { randomUUID } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as contents from '@zukumi/model';
import * as service from '@zukumi/model/service';
import { afterAll, beforeAll, beforeEach, expect, inject, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.ts';
import {
  boardRequests,
  isBoardRoute,
  send,
  type BoardRequest,
  type PlainAnswer,
} from './support/board-requests.ts';
import type { Answer } from './support/client.ts';
import { Club, isAllowed, withRights, type Standing } from './support/club.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const model = { ...contents, ...service };

const minute = 60_000;
const reasonRoute = 'POST /api/boards/:board/reason';
const reasonRequest: BoardRequest = {
  ...{ row: 'see', needs: 'view', status: 204 },
  body: () => ({ reason: 'security' }),
};

let server: TestServer;
let club: Club;

beforeAll(async () => {
  server = await startServer();
  club = await Club.found(server);
});

beforeEach(async () => {
  await club.signInAgain();
});

afterAll(async () => {
  await server.close();
});

/** Sends the request to a new board on which everything is there that it asks for. */
async function answerFor(
  standing: Standing,
  route: string,
  request: BoardRequest,
): Promise<{ answer: PlainAnswer; toMissing: () => Promise<PlainAnswer> }> {
  const { place, parts } = await club.placeFor(standing, request.prepare);
  const { owner, board, asker } = place;
  if (request.inTrash === true) await owner.request('POST', `/api/boards/${board}/trash`);
  return {
    answer: await send(asker, route, request, { place, parts }),
    toMissing: () =>
      send(asker, route, request, {
        place: { ...place, board: randomUUID() },
        parts,
      }),
  };
}

/** The status and, if the request was refused, why. */
function outcomeOf({ status, body }: PlainAnswer): readonly [number, string | null] {
  return [status, status < 400 ? null : model.problemSchema.parse(JSON.parse(body)).code];
}

/** Everything else stays, also what no schema knows, because any difference tells something. */
function withoutRequestId(body: unknown): unknown {
  return typeof body === 'object' ? { ...body, requestId: null } : body;
}

const granted = ({ status }: BoardRequest) => [status, null] as const;
const refused = ({ isKeptQuiet }: BoardRequest) =>
  isKeptQuiet === true ? ([404, 'not_found'] as const) : ([403, 'forbidden'] as const);

const everyRequest = Object.entries(boardRequests)
  .flatMap(([route, requests]) =>
    [requests].flat().map((request: BoardRequest) => ({ route, request })),
  )
  .map(({ route, request }) => {
    const { what } = request;
    return [`${route}${what === undefined ? '' : ` (${what})`}`, route, request] as const;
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
  const routes = new Set<string>();
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRoute', ({ method, url }) => {
      for (const each of [method].flat()) if (each !== 'HEAD') routes.add(`${each} ${url}`);
    });
  await app.init();
  await app.close();
  await rm(directory, { recursive: true });
  return [...routes];
}

it('ZUG-10 AK2: with every route of a board should find a request in the table', async () => {
  const routes = await registeredRoutes();

  expect([...Object.keys(boardRequests), reasonRoute].toSorted()).toEqual(
    routes.filter(isBoardRoute).toSorted(),
  );
});

/** Requests that name the board in what they send. The key is the schema the server checks it with. */
const namedInBody: Readonly<Record<string, (board: string) => Promise<Answer>>> = {
  accessRequestCreateSchema: (board) =>
    club.member.request('POST', '/api/access-requests', { body: { board } }),
  templateSaveSchema: (board) =>
    club.member.request('POST', '/api/own-templates', {
      headers: { 'idempotency-key': randomUUID() },
      body: { board, frame: null, name: 'Plans', audience: { type: 'personal' } },
    }),
  placeOfBoardsSchema: async (board) => {
    const answer = await club.member.request('POST', '/api/boards/place/preview', {
      body: { boards: [board], place: { type: 'personal' } },
    });
    // The answer repeats the ids from the request, which differ here.
    const { previews } = model.placePreviewsSchema.parse(answer.body);
    return { ...answer, body: previews.map(({ preview }) => preview) };
  },
  // Only possible with a blocked account. The board belongs to somebody else.
  handoverSchema: async (board) => {
    const account = `/api/organization/accounts/${accountOf('jonas')}`;
    await club.administration.request('PUT', `${account}/block`);
    return club.administration.request('POST', `${account}/handover`, {
      body: { board, to: accountOf('lotte') },
    });
  },
};

/** Names of all schemas for input from outside, and of queries that carry an id of a board. */
function inputsNamingBoards(): string[] {
  const root = new URL('../src/', import.meta.url);
  const sources = globSync('**/*.ts', { cwd: root }).map((path) =>
    readFileSync(new URL(path, root), 'utf8'),
  );
  const found = (pattern: RegExp): string[] =>
    sources.flatMap((source) => [...source.matchAll(pattern)].flatMap(([, name]) => name ?? []));
  const schemas = found(/new SchemaPipe\(\s*(\w+Schema)\b/g).filter(namesBoard);
  return [...new Set([...schemas, ...found(/@Query\('(\w*board\w*)'/gi)])];
}

function namesBoard(name: string): boolean {
  const schema: unknown = Reflect.get(model, name);
  if (!(schema instanceof z.ZodType)) return false;
  const written = JSON.stringify(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }));
  return /"boards?":\{/.test(written);
}

it('ZUG-10 AK2: with every board named in a request should find it in the table', () => {
  expect(inputsNamingBoards().toSorted()).toEqual(Object.keys(namedInBody).toSorted());
});

it.each(Object.entries(namedInBody))(
  'ZUG-10 AK2: with a board in the request (%s) should not tell whether it exists',
  async (_schema, ask) => {
    const board = await club.owner.createBoard();

    const answers = [await ask(board), await ask(randomUUID())];

    const [hidden, missing] = answers.map(({ status, body }) => [status, withoutRequestId(body)]);
    expect(hidden).toEqual(missing);
  },
);

it.each([...everyRequest, [reasonRoute, reasonRoute, reasonRequest] as const])(
  'ZUG-10 AK2: with no access should answer %s as if there was no board',
  async (_name, route, request) => {
    const { answer, toMissing } = await answerFor('none', route, request);

    expect(outcomeOf(answer)).toEqual([404, 'not_found']);
    expect(answer).toEqual(await toMissing());
  },
);

it.each(everyRequest)(
  'ZUG-11 AK1: with each right should answer %s by the table',
  async (_name, route, request) => {
    const outcomes = [];
    for (const standing of withRights) {
      outcomes.push([standing, outcomeOf((await answerFor(standing, route, request)).answer)]);
    }

    expect(outcomes).toEqual(
      withRights.map((standing) => [
        standing,
        isAllowed(standing, request) ? granted(request) : refused(request),
      ]),
    );
  },
);

it.each(everyRequest)(
  'ZUG-10 AK5: with the administration outside should answer %s only as far as the reason goes',
  async (_name, route, request) => {
    const before = await answerFor('before', route, request);
    const during = await answerFor('visit', route, request);

    const { forVisit, beforeReason } = request;
    expect([outcomeOf(before.answer), outcomeOf(during.answer)]).toEqual([
      beforeReason === true ? granted(request) : [403, 'reason_needed'],
      (forVisit ?? isAllowed('visit', request)) ? granted(request) : refused(request),
    ]);
  },
);

it.each(withRights)(
  'ZUG-10 AK5: with the standing "%s" should not take a reason, because only the administration needs one',
  async (standing) => {
    const { answer } = await answerFor(standing, reasonRoute, reasonRequest);

    expect(outcomeOf(answer)).toEqual([400, 'invalid_request']);
  },
);

it('ZUG-10 AK5: with no reason yet should tell the administration nothing but name, place and right', async () => {
  const board = await club.createBoard();

  const { headers, body } = await club.administration.request('GET', `/api/boards/${board}`);

  expect(body).toEqual({
    ...{ id: board, name: 'Plans', right: 'none', needsReason: true },
    place: {
      type: 'team',
      team: { id: club.team, name: 'Club', color: 'ocean', sign: 'leaf' },
      project: null,
    },
  });
  expect(headers.get('etag')).toBeNull();
});

it('ZUG-10 AK5: with a reason should close the board again after 60 minutes', async () => {
  const board = await club.createBoard();
  await club.giveReason(board);
  const look = async () => {
    const { status } = await club.administration.request('GET', `/api/boards/${board}/document`);
    return status;
  };

  server.advanceTime(59 * minute);
  const shortBefore = await look();
  server.advanceTime(minute);

  expect([shortBefore, await look()]).toEqual([200, 403]);
});
