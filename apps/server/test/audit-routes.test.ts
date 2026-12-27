import { randomUUID } from 'node:crypto';
import {
  accessRequestsSchema,
  emptyTextField,
  idSchema,
  kinds,
  type Id,
  type RecordedAction,
  type TemplateAudience,
} from '@zukumi/model';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { linkGuestRoutes } from '../src/identity/link-guest-routes.ts';
import { offerDeletion, orderDeletion, resetDeletionOffer } from './support/account-deletion.ts';
import {
  boardRequests,
  isBoardRoute,
  send,
  type BoardRequest,
  type BoardRoute,
} from './support/board-requests.ts';
import { Client } from './support/client.ts';
import { Club } from './support/club.ts';
import { createLink, join } from './support/guests.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

/**
 * Every route that changes something and leaves an entry in the audit log. Brackets tell requests of one
 * route apart.
 */
const recorded: Readonly<Record<string, RecordedAction | readonly RecordedAction[]>> = {
  'POST /auth/demo': 'sign_in',

  'PATCH /api/organization': 'organization.changed',
  'PATCH /api/organization/accounts/:account': 'account.role_changed',
  'PUT /api/organization/accounts/:account/block': 'account.blocked',
  'DELETE /api/organization/accounts/:account/block': 'account.unblocked',
  'POST /api/organization/accounts/:account/deletion': 'account.deletion_ordered',
  'DELETE /api/organization/accounts/:account/deletion': 'account.deletion_cancelled',
  'DELETE /api/organization/accounts/:account/links': 'link.revoked',
  'POST /api/organization/accounts/:account/handover': 'board.owner_changed',

  'POST /api/teams': 'team.created',
  'DELETE /api/teams/:team': 'team.deleted',
  'PUT /api/teams/:team/members/:account': 'team.member_changed',
  'DELETE /api/teams/:team/members/:account': 'team.member_changed',
  'DELETE /api/teams/:team/members/:account (with rights of their own)': [
    'team.member_changed',
    'team.rights_removed',
  ],
  'DELETE /api/projects/:project': 'project.deleted',
  'PUT /api/projects/:project/access/:account': 'project.access_changed',
  'DELETE /api/projects/:project/access/:account': 'project.access_changed',

  'DELETE /api/own-templates/:template (of a team)': 'template.deleted',
  'DELETE /api/own-templates/:template (of the organization)': 'template.deleted',

  'POST /api/access-requests/:request/answer': 'board.access_changed',
  'POST /api/boards/:board/reason': 'board.opened_with_reason',
  'PATCH /api/boards/:board/access': 'board.default_changed',
  'PUT /api/boards/:board/access/:account': 'board.access_changed',
  'DELETE /api/boards/:board/access/:account': 'board.access_changed',
  'POST /api/boards/:board/invitations': 'board.access_changed',
  'PATCH /api/boards/:board (who may export)': 'board.export_changed',
  'DELETE /api/boards/:board/guests/:guest': 'board.guest_removed',
  'POST /api/boards/:board/links': 'link.created',
  // The former one and the one that takes its place.
  'POST /api/boards/:board/links/:link/replace': ['link.created', 'link.replaced'],
  'DELETE /api/boards/:board/links/:link': 'link.revoked',
  'PUT /api/boards/:board/place': 'board.place_changed',
  'DELETE /api/boards/:board/versions/:version': 'board.version_deleted',
  'POST /api/boards/:board/deleted/erase': 'board.objects_erased',
  'POST /api/boards/:board/erase': 'board.erased',
};

/** Every other route that is not only for reading, by the reason why it leaves no entry. */
const notRecorded: Readonly<Record<string, readonly string[]>> = {
  'concerns only the person': [
    'POST /auth/logout',
    'POST /auth/logout-all',
    'PATCH /api/me/preferences',
    'PUT /api/me/notifications/read',
    'PUT /api/boards/:board/visit',
    'PUT /api/boards/:board/favorite',
    'DELETE /api/boards/:board/favorite',
    'PUT /api/boards/:board/comments/:thread/read',
  ],
  'changes nothing': [
    'POST /auth/forget-pictures',
    'POST /api/invitations',
    'POST /api/organization/domains-check',
    'POST /api/problems',
    'POST /api/boards/:board/place/preview',
    'POST /api/boards/:board/rounds/preview',
  ],
  'uses a link that is in the log, or asks for something whose answer will be': [
    'POST /api/invitations/accept',
    'POST /api/guest',
    'POST /api/access-requests',
  ],
  'gives nobody else a right and takes none away': [
    'POST /api/boards',
    'POST /api/boards/:board/copies',
    'PATCH /api/teams/:team',
    'POST /api/teams/:team/projects',
    'PATCH /api/projects/:project',
    'PATCH /api/boards/:board (the name)',
    'POST /api/own-templates',
  ],
  'takes a copy from nobody but the person': ['DELETE /api/own-templates/:template (personal)'],
  'can be taken back, only deleting for good is recorded': [
    'POST /api/boards/:board/trash',
    'DELETE /api/boards/:board/trash',
  ],
  'is work on the board, which the log leaves out on purpose': [
    'POST /api/boards/:board/comments',
    'POST /api/boards/:board/comments/:thread',
    'PATCH /api/boards/:board/comments/:thread/:comment',
    'DELETE /api/boards/:board/comments/:thread/:comment',
    'POST /api/boards/:board/comments/:thread/:comment/restore',
    'PUT /api/boards/:board/comments/:thread/resolved',
    'PUT /api/boards/:board/reactions/:object',
    'DELETE /api/boards/:board/reactions/:object',
    'POST /api/boards/:board/reactions/clear',
    'DELETE /api/boards/:board/reactions/clear/:step',
    'PUT /api/boards/:board/media/:picture',
    'POST /api/boards/:board/templates/:template',
    'POST /api/boards/:board/own-templates/:template',
    'POST /api/boards/:board/versions',
    'PATCH /api/boards/:board/versions/:version',
    'POST /api/boards/:board/versions/:version/restore',
    'POST /api/boards/:board/reports',
    'DELETE /api/boards/:board/reports/:report',
    'POST /api/boards/:board/frames/:frame/hide',
    'POST /api/boards/:board/frames/:frame/show',
    'POST /api/boards/:board/objects/:object/hide',
    'POST /api/boards/:board/objects/:object/show',
    'PATCH /api/boards/:board/workshop',
    'PUT /api/boards/:board/workshop/timer',
    'DELETE /api/boards/:board/workshop/timer',
    'POST /api/boards/:board/workshop/time',
    'PUT /api/boards/:board/workshop/agenda',
    'POST /api/boards/:board/workshop/agenda/next',
    'PUT /api/boards/:board/workshop/presenter-notes/:frame',
    // Guests named here may lead the workshop. Their access to the board stays the same.
    'PUT /api/boards/:board/workshop/facilitators',
    'PUT /api/boards/:board/workshop/moderator',
    'POST /api/boards/:board/workshop/moderator/request',
    'POST /api/boards/:board/workshop/finish',
    'POST /api/boards/:board/rounds',
    'POST /api/boards/:board/rounds/:round/late',
    'PUT /api/boards/:board/rounds/:round/done',
    'DELETE /api/boards/:board/rounds/:round/done',
    'POST /api/boards/:board/rounds/:round/reveal',
    'POST /api/boards/:board/rounds/:round/continue',
    'POST /api/boards/:board/rounds/:round/off',
    'POST /api/boards/:board/votes',
    'POST /api/boards/:board/votes/:vote/close',
    'PUT /api/boards/:board/votes/:vote/choices/:object',
    'PUT /api/boards/:board/votes/:vote/done',
    'DELETE /api/boards/:board/votes/:vote/done',
  ],
};

/** Without what tells several requests of one route apart. */
const routesOf = (names: readonly string[]): string[] =>
  [...new Set(names.map((name) => name.replace(/ \(.*\)$/, '')))].toSorted();

const expectedActions = (name: string): readonly string[] => [recorded[name] ?? []].flat();

interface Outcome {
  readonly isDone: boolean;
  /** Of the entries the request has left in the log, by name. */
  readonly actions: readonly string[];
}

/** Compares the log before and after, because preparing a request leaves entries as well. */
async function outcomeOf(
  { database }: TestServer,
  ask: () => Promise<{ readonly status: number }>,
): Promise<Outcome> {
  const entries = () => database.selectFrom('audit_event').select(['id', 'action']).execute();
  const known = new Set((await entries()).map(({ id }) => id));
  const { status } = await ask();
  const added = (await entries()).filter(({ id }) => !known.has(id));
  return { isDone: status < 300, actions: added.map(({ action }) => action).toSorted() };
}

it('VWC-01 AK1: with every route that is not only for reading should have decided whether it is recorded', () => {
  const decided = [...Object.keys(recorded), ...Object.values(notRecorded).flat()];

  const changing = Object.keys(linkGuestRoutes).filter((route) => !route.startsWith('GET '));

  // A missing route is a new one. Record what it does, or add it above with the reason why not.
  expect(routesOf(decided)).toEqual(changing.toSorted());
});

describe('on a board', () => {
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

  const changes = Object.entries(boardRequests)
    .filter(([route]) => !route.startsWith('GET '))
    .flatMap(([route, requests]) =>
      [requests].flat().map((request: BoardRequest): [string, BoardRoute, BoardRequest] => {
        const what = request.what === undefined ? '' : ` (${request.what})`;
        return [`${route}${what}`, route as BoardRoute, request];
      }),
    );

  it.each(changes)(
    'VWC-01 AK1, AK5: with %s should leave exactly the entries that are asked for',
    async (name, route, request) => {
      const { place, parts } = await club.placeFor('full', request.prepare);
      const { owner, asker, board } = place;
      if (request.inTrash) await owner.request('POST', `/api/boards/${board}/trash`);

      const outcome = await outcomeOf(server, () => send(asker, route, request, place, parts));

      expect(outcome).toEqual({ isDone: true, actions: expectedActions(name) });
    },
  );
});

describe('elsewhere', () => {
  type Ask = () => Promise<{ readonly status: number }>;

  let server: TestServer;
  /** Owner of the organization. */
  let mira: Client;
  let aylin: Client;

  beforeEach(async () => {
    server = await startServer();
    [mira, aylin] = await Promise.all([server.signIn('mira'), server.signIn('aylin')]);
  });

  afterEach(async () => {
    resetDeletionOffer();
    await server.close();
  });

  /** Sends what a later request needs. Returns the id in the answer, if there is one. */
  async function made(client: Client, method: string, path: string, body?: unknown): Promise<Id> {
    const answer = await client.request(method, path, { body });
    if (answer.status >= 300) throw new Error(`${method} ${path}: ${String(answer.status)}`);
    const id = idSchema.safeParse((answer.body as { id?: unknown } | undefined)?.id);
    return id.success ? id.data : '';
  }

  const look = { name: 'Club', color: 'ocean', sign: 'leaf' };
  const newTeam = () => made(aylin, 'POST', '/api/teams', look);
  const newProject = async (team: Id) =>
    made(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const accountPath = (person: Person, rest = '') =>
    `/api/organization/accounts/${accountOf(person)}${rest}`;
  const newKey = () => ({ 'idempotency-key': randomUUID() });
  const linkToken = async () => (await createLink(aylin, await aylin.createBoard())).token;

  /** Nothing can be saved from an empty board. */
  async function boardWithNote(client: Client): Promise<Id> {
    const [board, id] = [await client.createBoard(), randomUUID()];
    const props = { ...kinds.note.defaults(), x: 0, y: 0, order: 'V00000' };
    const note = { id, kind: 'note', props, texts: { text: emptyTextField(id) } } as const;
    await server.app
      .get(Documents)
      .change(board, () =>
        Promise.resolve({ operations: [{ op: 'put', object: note }], result: null }),
      );
    return board;
  }

  const saveTemplate = (
    client: Client,
    board: Id,
    audience: TemplateAudience = { type: 'personal' },
  ) =>
    client.request('POST', '/api/own-templates', {
      headers: newKey(),
      body: { board, frame: null, name: 'Plans', audience },
    });

  async function deletionOfTemplate(client: Client, audience?: TemplateAudience): Promise<Ask> {
    const { status, body } = await saveTemplate(client, await boardWithNote(client), audience);
    if (status !== 201) throw new Error(`The template was refused with ${String(status)}`);
    return () => client.request('DELETE', `/api/own-templates/${(body as { id: Id }).id}`);
  }

  /** Each prepares everything and returns the request itself. */
  const requests: Readonly<Record<string, () => Promise<Ask> | Ask>> = {
    'POST /auth/demo': () => () =>
      new Client(server.url).request('POST', '/auth/demo', { body: { person: 'mira' } }),
    'POST /auth/logout': () => () => aylin.request('POST', '/auth/logout'),
    'POST /auth/logout-all': () => () => aylin.request('POST', '/auth/logout-all'),
    'POST /auth/forget-pictures': () => () => aylin.request('POST', '/auth/forget-pictures'),

    'POST /api/invitations': async () => {
      const token = await linkToken();
      return () => mira.request('POST', '/api/invitations', { body: { token } });
    },
    'POST /api/invitations/accept': async () => {
      const token = await linkToken();
      return () => mira.request('POST', '/api/invitations/accept', { body: { token } });
    },
    'POST /api/guest': async () => {
      const token = await linkToken();
      return () => join(new Client(server.url), token);
    },
    'PATCH /api/me/preferences': () => () =>
      aylin.request('PATCH', '/api/me/preferences', { body: { colorScheme: 'dark' } }),
    'PUT /api/me/notifications/read': () => () =>
      aylin.request('PUT', '/api/me/notifications/read', {
        body: { until: new Date().toISOString() },
      }),
    'POST /api/problems': () => () =>
      aylin.request('POST', '/api/problems', {
        body: { requestId: null, browser: 'Firefox 151', version: '1.0.0' },
      }),
    'POST /api/boards': () => () =>
      aylin.request('POST', '/api/boards', {
        headers: newKey(),
        body: { name: 'Plans', language: 'en' },
      }),
    'POST /api/boards/:board/reason': async () => {
      const team = await newTeam();
      const place = { type: 'team', team, project: null };
      const { body } = await aylin.request('POST', '/api/boards', {
        headers: newKey(),
        body: { name: 'Plans', language: 'en', place },
      });
      const { id } = body as { id: Id };
      return () =>
        mira.request('POST', `/api/boards/${id}/reason`, { body: { reason: 'security' } });
    },

    'PATCH /api/organization': () => () =>
      mira.request('PATCH', '/api/organization', {
        headers: { 'if-match': '"0"' },
        body: { name: 'Club house' },
      }),
    'POST /api/organization/domains-check': () => () =>
      mira.request('POST', '/api/organization/domains-check', {
        body: { allowedDomains: ['example.org'] },
      }),
    'PATCH /api/organization/accounts/:account': () => () =>
      mira.request('PATCH', accountPath('aylin'), { body: { role: 'admin' } }),
    'PUT /api/organization/accounts/:account/block': () => () =>
      mira.request('PUT', accountPath('aylin', '/block')),
    'DELETE /api/organization/accounts/:account/block': async () => {
      await made(mira, 'PUT', accountPath('aylin', '/block'));
      return () => mira.request('DELETE', accountPath('aylin', '/block'));
    },
    'POST /api/organization/accounts/:account/deletion': () => {
      offerDeletion(true);
      return () => orderDeletion(mira, accountOf('aylin'));
    },
    'DELETE /api/organization/accounts/:account/deletion': async () => {
      offerDeletion(true);
      await orderDeletion(mira, accountOf('aylin'));
      return () => mira.request('DELETE', accountPath('aylin', '/deletion'));
    },
    'DELETE /api/organization/accounts/:account/links': async () => {
      const board = await mira.createBoard();
      await mira.share(board, accountOf('aylin'), 'full');
      await createLink(aylin, board);
      await made(mira, 'PUT', accountPath('aylin', '/block'));
      return () => mira.request('DELETE', accountPath('aylin', '/links'));
    },
    'POST /api/organization/accounts/:account/handover': async () => {
      const board = await aylin.createBoard();
      await aylin.share(board, accountOf('emil'), 'view');
      await made(mira, 'PUT', accountPath('aylin', '/block'));
      const body = { board, to: accountOf('emil') };
      return () => mira.request('POST', accountPath('aylin', '/handover'), { body });
    },

    'POST /api/teams': () => () => aylin.request('POST', '/api/teams', { body: look }),
    'PATCH /api/teams/:team': async () => {
      const team = await newTeam();
      return () => aylin.request('PATCH', `/api/teams/${team}`, { body: { name: 'Choir' } });
    },
    'DELETE /api/teams/:team': async () => {
      const team = await newTeam();
      return () => aylin.request('DELETE', `/api/teams/${team}`);
    },
    'PUT /api/teams/:team/members/:account': async () => {
      const path = `/api/teams/${await newTeam()}/members/${accountOf('emil')}`;
      return () => aylin.request('PUT', path, { body: { role: 'member' } });
    },
    'DELETE /api/teams/:team/members/:account': async () => {
      const path = `/api/teams/${await newTeam()}/members/${accountOf('emil')}`;
      await made(aylin, 'PUT', path, { role: 'member' });
      return () => aylin.request('DELETE', path);
    },
    'DELETE /api/teams/:team/members/:account (with rights of their own)': async () => {
      const team = await newTeam();
      const project = await newProject(team);
      const path = `/api/teams/${team}/members/${accountOf('emil')}`;
      await made(aylin, 'PUT', path, { role: 'member' });
      await made(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('emil')}`, {
        right: 'full',
      });
      return () => aylin.request('DELETE', path);
    },
    'POST /api/teams/:team/projects': async () => {
      const path = `/api/teams/${await newTeam()}/projects`;
      return () => aylin.request('POST', path, { body: { name: 'Spring' } });
    },
    'PATCH /api/projects/:project': async () => {
      const path = `/api/projects/${await newProject(await newTeam())}`;
      return () => aylin.request('PATCH', path, { body: { name: 'Summer' } });
    },
    'DELETE /api/projects/:project': async () => {
      const path = `/api/projects/${await newProject(await newTeam())}`;
      return () => aylin.request('DELETE', path);
    },
    'PUT /api/projects/:project/access/:account': async () => {
      const project = await newProject(await newTeam());
      const path = `/api/projects/${project}/access/${accountOf('emil')}`;
      return () => aylin.request('PUT', path, { body: { right: 'view' } });
    },
    'DELETE /api/projects/:project/access/:account': async () => {
      const project = await newProject(await newTeam());
      const path = `/api/projects/${project}/access/${accountOf('emil')}`;
      await made(aylin, 'PUT', path, { right: 'view' });
      return () => aylin.request('DELETE', path);
    },

    'POST /api/access-requests': async () => {
      const body = { board: await aylin.createBoard() };
      return () => mira.request('POST', '/api/access-requests', { body });
    },
    'POST /api/access-requests/:request/answer': async () => {
      const board = await aylin.createBoard();
      await made(mira, 'POST', '/api/access-requests', { board });
      const path = `/api/boards/${board}/access-requests`;
      const { requests: open } = await aylin.get(path, accessRequestsSchema);
      const answer = `/api/access-requests/${open[0]?.id ?? ''}/answer`;
      return () => aylin.request('POST', answer, { body: { right: 'view' } });
    },
    'POST /api/own-templates': async () => {
      const board = await boardWithNote(aylin);
      return () => saveTemplate(aylin, board);
    },
    'DELETE /api/own-templates/:template (personal)': () => deletionOfTemplate(aylin),
    'DELETE /api/own-templates/:template (of a team)': async () =>
      deletionOfTemplate(aylin, { type: 'team', team: await newTeam() }),
    'DELETE /api/own-templates/:template (of the organization)': () =>
      deletionOfTemplate(mira, { type: 'organization' }),
  };

  it('VWC-01 AK1: with every route beside the boards should find a request for it', () => {
    const others = Object.keys(linkGuestRoutes).filter(
      (route) => !route.startsWith('GET ') && !(isBoardRoute(route) && route in boardRequests),
    );

    expect(routesOf(Object.keys(requests))).toEqual(others.toSorted());
  });

  it.each(Object.entries(requests))(
    'VWC-01 AK1, AK5: with %s should leave exactly the entries that are asked for',
    async (route, prepare) => {
      const ask = await prepare();

      const outcome = await outcomeOf(server, ask);

      expect(outcome).toEqual({ isDone: true, actions: expectedActions(route) });
    },
  );
});
