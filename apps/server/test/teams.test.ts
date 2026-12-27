import { randomUUID } from 'node:crypto';
import {
  accessListSchema,
  accessRequestsSchema,
  auditPageSchema,
  belongingsSchema,
  boardDetailsSchema,
  boardPageSchema,
  foundBoardSchema,
  idSchema,
  limits,
  meSchema,
  notificationPageSchema,
  placePreviewSchema,
  problemSchema,
  projectAccessSchema,
  projectsSchema,
  teamLeavingSchema,
  teamMembersSchema,
  teamsSchema,
  type Id,
  type PlaceChange,
} from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Bus } from '../src/bus/bus.ts';
import type { Database } from '../src/database/database.ts';
import { Sessions } from '../src/identity/sessions.ts';
import { offerDeletion, orderDeletion, resetDeletionOffer } from './support/account-deletion.ts';
import { type Client } from './support/client.ts';
import { acceptLink, createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { meetAtLock, queueBehindLock } from './support/locks.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
let server: TestServer;
/** Owner of the organization. */
let mira: Client;
let aylin: Client;
let emil: Client;
/** Guest of the organization. */
let lotte: Client;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin, emil, lotte] = await Promise.all([
    server.signIn('mira'),
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('lotte'),
  ]);
});

afterEach(async () => {
  resetDeletionOffer();
  await server.close();
});

/** Sends a request and expects it to work. Returns the id in the answer, if there is one. */
async function ask(client: Client, method: string, path: string, body?: unknown): Promise<Id> {
  const answer = await client.request(method, path, { body });
  if (answer.status >= 300) {
    throw new Error(`${method} ${path} failed with ${String(answer.status)}`);
  }
  const id = idSchema.safeParse((answer.body as { id?: unknown } | undefined)?.id);
  return id.success ? id.data : '';
}

const createTeam = (client: Client, name = 'Workshop'): Promise<Id> =>
  ask(client, 'POST', '/api/teams', { name, color: 'ocean', sign: 'leaf' });

const memberPath = (team: Id, person: Person): string =>
  `/api/teams/${team}/members/${accountOf(person)}`;

const makeGuest = (person: Person) =>
  mira.request('PATCH', `/api/organization/accounts/${accountOf(person)}`, {
    body: { role: 'guest' },
  });

const putMember = (client: Client, team: Id, person: Person, role = 'member') =>
  client.request('PUT', memberPath(team, person), { body: { role } });

async function createBoard(client: Client, team: Id, project: Id | null = null): Promise<Id> {
  const { body } = await client.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project } },
  });
  return boardDetailsSchema.parse(body).id;
}

async function rightOf(client: Client, board: Id): Promise<string> {
  const { status, body } = await client.request('GET', `/api/boards/${board}`);
  return status === 200 ? foundBoardSchema.parse(body).right : String(status);
}

// Teams

it('ZUG-07 AK1: with a new team should make its creator the owner', async () => {
  const team = await createTeam(aylin);

  const { teams } = await aylin.get('/api/teams', teamsSchema);
  expect(teams).toEqual([
    { id: team, name: 'Workshop', color: 'ocean', sign: 'leaf', role: 'owner' },
  ]);
});

it('ZUG-07 AK1: with a guest of the organization should refuse to create a team', async () => {
  const { status } = await lotte.request('POST', '/api/teams', {
    body: { name: 'Workshop', color: 'ocean', sign: 'leaf' },
  });

  expect(status).toBe(403);
});

it('ZUG-10 AK2: with a team of others should answer as if there was none', async () => {
  const team = await createTeam(aylin);

  const { status } = await emil.request('GET', `/api/teams/${team}`);

  expect(status).toBe(404);
});

it('with all teams asked for should list them for the administration only', async () => {
  const team = await createTeam(aylin);

  const { teams } = await mira.get('/api/teams?all=true', teamsSchema);

  expect(teams).toMatchObject([{ id: team, role: null }]);
  expect((await emil.request('GET', '/api/teams?all=true')).status).toBe(403);
});

it('VWC-01 AK1: with a team created and deleted should record who has done both', async () => {
  const team = await createTeam(aylin);
  await ask(aylin, 'DELETE', `/api/teams/${team}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'target_type'])
    .where('target_id', '=', team)
    .where('action', 'in', ['team.created', 'team.deleted'])
    .orderBy('happened_at')
    .execute();

  expect(events).toEqual([
    { action: 'team.created', actor_id: accountOf('aylin'), target_type: 'team' },
    { action: 'team.deleted', actor_id: accountOf('aylin'), target_type: 'team' },
  ]);
});

it('with a team that still has a board should not delete it', async () => {
  const team = await createTeam(aylin);
  await createBoard(aylin, team);

  const { status, body } = await aylin.request('DELETE', `/api/teams/${team}`);

  expect(status).toBe(409);
  expect(body).toMatchObject({ code: 'team_not_empty' });
});

it('ZUG-07 AK3: with two last owners leaving at the same time should keep one', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'owner');

  const results = await Promise.all([
    aylin.request('DELETE', memberPath(team, 'aylin')),
    emil.request('DELETE', memberPath(team, 'emil')),
  ]);

  expect(results.map(({ status }) => status).toSorted()).toEqual([204, 409]);
});

it.each([
  ['the owner', () => aylin],
  ['the administration', () => mira],
])('ZUG-07 AK3: with %s taking the last owner down should refuse it', async (_case, client) => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'admin');

  const { status, body } = await putMember(client(), team, 'aylin');

  const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect([status, body]).toMatchObject([409, { code: 'last_owner' }]);
  expect(members.find(({ person }) => person.id === accountOf('aylin'))?.role).toBe('owner');
});

it('ZUG-07 AK3: with two last owners stepping down at the same time should keep one', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'owner');

  const results = await Promise.all([
    putMember(aylin, team, 'aylin'),
    putMember(emil, team, 'emil'),
  ]);

  const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect(results.map(({ status }) => status).toSorted()).toEqual([204, 409]);
  expect(members.filter(({ role }) => role === 'owner')).toHaveLength(1);
});

it.each([
  ['a member', 'member', 'lotte', 'guest', 403],
  ['an administrator taking an owner down', 'admin', 'aylin', 'member', 403],
  ['an administrator adding a guest', 'admin', 'lotte', 'guest', 204],
  ['an administrator making a guest a member', 'admin', 'lotte', 'member', 400],
] as const)(
  'with %s should answer to a change of members',
  async (_case, own, whom, role, expected) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil', own);

    const { status } = await putMember(emil, team, whom, role);

    expect(status).toBe(expected);
  },
);

it('ZUG-10 AK5: with the administration outside should not let it join without a trace', async () => {
  const team = await createTeam(aylin);

  const own = await putMember(mira, team, 'mira', 'admin');
  const other = await putMember(mira, team, 'emil', 'member');

  expect([own.status, other.status]).toEqual([403, 204]);
});

it('ZUG-07 AK4: with somebody leaving should show before what ends and then end it', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await createBoard(aylin, team);
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  await aylin.share(board, accountOf('emil'), 'full');
  await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('emil')}`, {
    right: 'view',
  });
  const before = await emil.get(`${memberPath(team, 'emil')}/leaving`, teamLeavingSchema);

  await ask(emil, 'DELETE', memberPath(team, 'emil'));

  const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  const { entries } = await aylin.get(`/api/projects/${project}/access`, projectAccessSchema);
  expect(before).toEqual({
    boards: [{ id: board, name: 'Plans', right: 'full' }],
    projects: [{ id: project, name: 'Spring', right: 'view' }],
  });
  expect(members.map(({ person }) => person.id)).toEqual([accountOf('aylin')]);
  expect(entries).toEqual([]);
  expect(await rightOf(emil, board)).toBe('404');
});

it('VWC-01 AK1: with somebody removed from a team should record in one entry what they had there, without bans', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const [first, second, closed] = [
    await createBoard(aylin, team),
    await createBoard(aylin, team),
    await createBoard(aylin, team),
  ];
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  await aylin.share(first, accountOf('emil'), 'full');
  await aylin.share(second, accountOf('emil'), 'view');
  await aylin.share(closed, accountOf('emil'), 'none');
  await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('emil')}`, {
    right: 'edit',
  });
  await ask(aylin, 'DELETE', memberPath(team, 'emil'));

  const { items } = await mira.get(
    '/api/organization/audit?action=team.rights_removed',
    auditPageSchema,
  );

  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    ...{ action: 'team.member_changed', exactAction: 'team.rights_removed' },
    actor: { id: accountOf('aylin') },
    target: { type: 'team', id: team },
    about: { id: accountOf('emil') },
    ...{ before: null, after: null },
  });
  expect(new Set(items[0]?.ended)).toEqual(
    new Set([
      { type: 'board', id: first, right: 'full', named: { name: 'Plans', isPersonalBoard: false } },
      {
        ...{ type: 'board', id: second, right: 'view' },
        named: { name: 'Plans', isPersonalBoard: false },
      },
      {
        ...{ type: 'project', id: project, right: 'edit' },
        named: { name: 'Spring', isPersonalBoard: false },
      },
    ]),
  );
});

it('ZUG-06 AK2: with a guest leaving a team should name the boards, but no project', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'lotte', 'guest');
  const board = await createBoard(aylin, team);
  await aylin.share(board, accountOf('lotte'), 'view');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('lotte')}`, {
    right: 'view',
  });
  const path = `${memberPath(team, 'lotte')}/leaving`;

  const [toGuest, toOwner] = [
    await lotte.get(path, teamLeavingSchema),
    await aylin.get(path, teamLeavingSchema),
  ];

  expect(toGuest).toEqual({ boards: [{ id: board, name: 'Plans', right: 'view' }], projects: [] });
  expect(toOwner.projects).toEqual([{ id: project, name: 'Spring', right: 'view' }]);
});

// Rights at boards of a team

it('ZUG-10: with a board of a team should give members the default and creators everything', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  await putMember(aylin, team, 'lotte', 'guest');
  const board = await createBoard(emil, team);
  const other = await createBoard(aylin, team);

  const rights = [
    await rightOf(emil, board),
    await rightOf(emil, other),
    await rightOf(aylin, board),
    await rightOf(lotte, board),
  ];

  expect(rights).toEqual(['full', 'edit', 'full', '404']);
});

it.each(['member', 'guest'] as const)(
  'ZUG-10 AK1: with the administration as a %s of the team should have full access without a reason',
  async (role) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'mira', role);
    const board = await createBoard(aylin, team);
    await ask(aylin, 'PATCH', `/api/boards/${board}/access`, { memberDefault: 'none' });
    const plain = await rightOf(mira, board);
    const { token } = await createLink(aylin, board, 'view');

    await acceptLink(mira, token);

    const { status } = await mira.request('GET', `/api/boards/${board}/document`);
    expect([plain, await rightOf(mira, board), status]).toEqual(['full', 'full', 200]);
  },
);

it('ZUG-10 AK1: with an administrator should give full access by any entry, and ask for a reason without one', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  // Only people without a role that counts can have an entry, so the role comes afterwards.
  await aylin.share(board, accountOf('emil'), 'view');
  const before = await rightOf(emil, board);
  await ask(mira, 'PATCH', `/api/organization/accounts/${accountOf('emil')}`, { role: 'admin' });

  const during = await rightOf(emil, board);

  await ask(aylin, 'DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);
  expect([before, during, await rightOf(emil, board)]).toEqual(['view', 'full', 'none']);
});

it('ZUG-10 AK1: with a guest of the organization in the team should give what entry and link give, but never more than editing', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'lotte', 'guest');
  const board = await createBoard(aylin, team);
  await ask(aylin, 'PATCH', `/api/boards/${board}/access`, { memberDefault: 'full' });
  const plain = await rightOf(lotte, board);
  const { token } = await createLink(aylin, board, 'comment');
  await acceptLink(lotte, token);
  const rights = [plain, await rightOf(lotte, board)];

  for (const right of ['view', 'edit', 'full', 'none']) {
    await aylin.share(board, accountOf('lotte'), right);
    rights.push(await rightOf(lotte, board));
  }

  expect(rights).toEqual(['404', 'comment', 'comment', 'edit', 'edit', '404']);
});

it('ZUG-10: with a ban at the project should hold until the board says otherwise', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await createBoard(aylin, team, project);
  const path = `/api/projects/${project}/access/${accountOf('emil')}`;

  await ask(aylin, 'PUT', path, { right: 'none' });
  const banned = await rightOf(emil, board);
  await aylin.share(board, accountOf('emil'), 'comment');

  expect([banned, await rightOf(emil, board)]).toEqual(['404', 'comment']);
});

it('ZUG-10 AK3: with a ban should close the open board', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await createBoard(aylin, team);
  const connection = await LiveConnection.join(emil, board);

  await aylin.share(board, accountOf('emil'), 'none');

  const { reason } = await connection.next('bye');
  expect(reason).toBe('no_access');
});

it('ZUG-10 AK3: with a ban while sessions cannot be checked should still close the open board', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'edit');
  const connection = await LiveConnection.join(emil, board);
  vi.spyOn(server.app.get(Sessions), 'stillValid').mockRejectedValue(new Error('No answer'));

  await aylin.share(board, accountOf('emil'), 'none');

  expect((await connection.next('bye')).reason).toBe('no_access');
});

it('ZUG-10 AK4: with a lower default for members should lower the right on open boards', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await createBoard(aylin, team);
  const connection = await LiveConnection.join(emil, board);

  await ask(aylin, 'PATCH', `/api/boards/${board}/access`, { memberDefault: 'view' });

  const { right } = await connection.next('access');
  expect(right).toBe('view');
});

it.each(['owner', 'admin'] as const)(
  'ZUG-10: with a ban for the %s of a team should refuse it, because it would change nothing',
  async (role) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil', role);
    const board = await createBoard(aylin, team);

    const { status } = await aylin.request(
      'PUT',
      `/api/boards/${board}/access/${accountOf('emil')}`,
      { body: { right: 'none' } },
    );

    expect(status).toBe(400);
  },
);

it('ZUG-12 AK2: with the access of a board should say where each right comes from', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  await putMember(aylin, team, 'jonas');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('lotte')}`, {
    right: 'view',
  });
  const board = await createBoard(aylin, team, project);
  await aylin.share(board, accountOf('emil'), 'none');

  const access = await aylin.get(`/api/boards/${board}/access`, accessListSchema);

  expect(access).toMatchObject({ memberDefault: 'edit', memberCount: 1 });
  expect(
    access.entries.map(({ person, right, source, entry }) => [person.name, right, source, entry]),
  ).toEqual([
    ['Aylin Torun', 'full', 'team_role', 'full'],
    ['Emil Brandstetter', 'none', 'board_entry', 'none'],
    ['Lotte Winkelried', 'view', 'project_entry', null],
  ]);
});

// A reason for the administration

it('ZUG-10 AK5: with the administration outside should show contents only after a reason', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  const details = await mira.get(`/api/boards/${board}`, foundBoardSchema);
  const closed = await mira.request('GET', `/api/boards/${board}/document`);
  const lists = await Promise.all(
    [aylin, mira].map((client) => client.get('/api/boards', boardPageSchema)),
  );

  const given = await mira.request('POST', `/api/boards/${board}/reason`, {
    body: { reason: 'support_request' },
  });

  const open = await mira.request('GET', `/api/boards/${board}/document`);
  server.advanceTime(61 * minute);
  const later = await mira.request('GET', `/api/boards/${board}/document`);
  const event = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_id', 'after'])
    .where('action', '=', 'board.opened_with_reason')
    .executeTakeFirst();
  expect(details).toMatchObject({ name: 'Plans', needsReason: true, right: 'none' });
  expect(lists.map(({ items }) => items.some(({ id }) => id === board))).toEqual([true, false]);
  expect(closed).toMatchObject({ status: 403, body: { code: 'reason_needed' } });
  expect([given.status, open.status, later.status]).toEqual([204, 200, 403]);
  expect(event).toEqual({
    actor_id: accountOf('mira'),
    target_id: board,
    after: 'support_request',
  });
});

it('ZUG-09 AK1: with a personal board should not even tell the administration that it exists', async () => {
  const board = await aylin.createBoard();

  const { status } = await mira.request('POST', `/api/boards/${board}/reason`, {
    body: { reason: 'security' },
  });

  expect([status, await rightOf(mira, board)]).toEqual([404, '404']);
});

// Projects

it('ZUG-06 AK2: with a board in a project should tell guests the team, but not the project', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await createBoard(aylin, team, project);
  await aylin.share(board, accountOf('lotte'), 'view');
  const { token } = await createLink(aylin, board, 'view');
  const robin = await joinedGuest(server.url, token);

  const [toLotte, toRobin, toEmil] = await Promise.all(
    [lotte, robin, emil].map((client) => client.get(`/api/boards/${board}`, boardDetailsSchema)),
  );
  const [listed, listedToEmil] = await Promise.all(
    [lotte, emil].map(async (client) => {
      const { items } = await client.get('/api/boards', boardPageSchema);
      return items.find(({ id }) => id === board);
    }),
  );

  const hidden = { type: 'team', team: { id: team, name: 'Workshop' }, project: null };
  const shown = { ...hidden, project: { id: project, name: 'Spring' } };
  expect(toLotte?.place).toMatchObject(hidden);
  expect(toRobin?.place).toMatchObject(hidden);
  expect(listed?.place).toMatchObject(hidden);
  expect(toEmil?.place).toMatchObject(shown);
  expect(listedToEmil?.place).toMatchObject(shown);
});

it('ZUG-08 AK6: with one project left to the limit should create only one, even with several requests at once', async () => {
  const team = await createTeam(aylin);
  await server.database
    .insertInto('project')
    .values(
      Array.from({ length: limits.projectsPerTeam - 1 }, (_, index) => ({
        id: randomUUID(),
        team_id: team,
        name: `Project ${String(index)}`,
      })),
    )
    .execute();

  const answers = await Promise.all(
    ['Spring', 'Summer', 'Autumn', 'Winter'].map((name) =>
      aylin.request('POST', `/api/teams/${team}/projects`, { body: { name } }),
    ),
  );

  const { projects } = await aylin.get(`/api/teams/${team}/projects`, projectsSchema);
  const refused = answers.filter(({ status }) => status !== 201);
  expect(refused.map(({ status, body }) => [status, problemSchema.parse(body).code])).toEqual(
    Array(3).fill([507, 'quota_exceeded']),
  );
  expect(projects).toHaveLength(limits.projectsPerTeam);
});

it('ZUG-08 AK6: with one team full should still let another create projects', async () => {
  const [full, other] = [await createTeam(aylin), await createTeam(aylin, 'Other')];
  await server.database
    .insertInto('project')
    .values(
      Array.from({ length: limits.projectsPerTeam }, (_, index) => ({
        id: randomUUID(),
        team_id: full,
        name: `Project ${String(index)}`,
      })),
    )
    .execute();

  const { status } = await aylin.request('POST', `/api/teams/${other}/projects`, {
    body: { name: 'Spring' },
  });

  expect(status).toBe(201);
});

it('ZUG-08 AK2: with a project deleted should keep its boards in the team', async () => {
  const team = await createTeam(aylin);
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await createBoard(aylin, team, project);

  await ask(aylin, 'DELETE', `/api/projects/${project}`);

  const { place } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
  const { projects } = await aylin.get(`/api/teams/${team}/projects`, projectsSchema);
  expect(place).toMatchObject({ type: 'team', team: { id: team }, project: null });
  expect(projects).toEqual([]);
});

it('VWC-01 AK1: with a project deleted should record who has done it and in which team', async () => {
  const team = await createTeam(aylin);
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });

  await ask(aylin, 'DELETE', `/api/projects/${project}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'target_type', 'before', 'after'])
    .where('target_id', '=', project)
    .execute();
  expect(events).toEqual([
    {
      ...{ action: 'project.deleted', actor_id: accountOf('aylin'), target_type: 'project' },
      ...{ before: { type: 'team', id: team }, after: null },
    },
  ]);
});

it('with the overview of a team or project should list only its boards', async () => {
  const team = await createTeam(aylin);
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const [inProject, inTeam] = [
    await createBoard(aylin, team, project),
    await createBoard(aylin, team),
  ];
  await aylin.createBoard();

  const [ofTeam, ofProject] = await Promise.all(
    [`team=${team}`, `project=${project}`].map((filter) =>
      aylin.get(`/api/boards?${filter}`, boardPageSchema),
    ),
  );

  expect(ofTeam?.items.map(({ id }) => id).toSorted()).toEqual([inProject, inTeam].toSorted());
  expect(ofProject?.items.map(({ id }) => id)).toEqual([inProject]);
});

// Moving

const move = (client: Client, board: Id, place: PlaceChange) =>
  client.request('PUT', `/api/boards/${board}/place`, { body: place });

it('ZUG-09 AK2: with a move into a team should name before who gains access, and then give it', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('lotte'), 'view');
  const place = { type: 'team', team, project: null } as const;
  const { body } = await aylin.request('POST', `/api/boards/${board}/place/preview`, {
    body: place,
  });
  const during = await rightOf(emil, board);

  const { status, body: moved } = await move(aylin, board, place);

  expect(placePreviewSchema.parse(body)).toMatchObject({
    gain: [{ id: accountOf('emil') }],
    lose: [],
    gainCount: 1,
    loseCount: 0,
  });
  expect(during).toBe('404');
  expect(status).toBe(200);
  expect(boardDetailsSchema.parse(moved).place).toMatchObject({ type: 'team', team: { id: team } });
  expect([await rightOf(emil, board), await rightOf(lotte, board)]).toEqual(['edit', 'view']);
});

it('BRD-04 AK2: with a move to another team should name who loses access', async () => {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
  await putMember(aylin, from, 'emil');
  await putMember(aylin, to, 'jonas');
  const board = await createBoard(aylin, from);

  const { body } = await aylin.request('POST', `/api/boards/${board}/place/preview`, {
    body: { type: 'team', team: to, project: null },
  });

  expect(placePreviewSchema.parse(body)).toMatchObject({
    gain: [{ id: accountOf('jonas') }],
    lose: [{ id: accountOf('emil') }],
  });
});

it('ZUG-09 AK2: with a personal board moved should let its owner keep full access', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await emil.createBoard();

  await move(emil, board, { type: 'team', team, project: null });

  expect(await rightOf(emil, board)).toBe('full');
});

it.each([
  ['a team of others', 404],
  ['a project of another team', 404],
] as const)('with a move into %s should refuse it', async (target, expected) => {
  const own = await createTeam(emil);
  const foreign = await createTeam(aylin);
  const project = await ask(aylin, 'POST', `/api/teams/${foreign}/projects`, { name: 'Spring' });
  const board = await emil.createBoard();
  const place =
    target === 'a team of others'
      ? { type: 'team' as const, team: foreign, project: null }
      : { type: 'team' as const, team: own, project };

  const { status } = await move(emil, board, place);

  expect(status).toBe(expected);
  expect(await rightOf(emil, board)).toBe('full');
});

/** The answers to the preview and to the move itself. */
async function tryToMove(client: Client, board: Id, place: PlaceChange): Promise<number[]> {
  const preview = await client.request('POST', `/api/boards/${board}/place/preview`, {
    body: place,
  });
  const moved = await move(client, board, place);
  return [preview.status, moved.status];
}

it('ZUG-08 AK4: with full access to the personal board of somebody else should not let anybody take it away', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'full');
  const team = await createTeam(emil);

  const answers = [
    await tryToMove(emil, board, { type: 'personal' }),
    await tryToMove(emil, board, { type: 'team', team, project: null }),
  ];

  const { place } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(answers).toEqual([
    [403, 403],
    [403, 403],
  ]);
  expect(place).toMatchObject({ type: 'personal', owner: { id: accountOf('aylin') } });
});

it('ZUG-08 AK4: with full access to a board of a team should not let a member take it to an own team', async () => {
  const [from, own] = [await createTeam(aylin, 'Old'), await createTeam(emil, 'Own')];
  await putMember(aylin, from, 'emil');
  const board = await createBoard(aylin, from);
  await aylin.share(board, accountOf('emil'), 'full');

  const answers = await tryToMove(emil, board, { type: 'team', team: own, project: null });

  const { place } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(answers).toEqual([403, 403]);
  expect(place).toMatchObject({ type: 'team', team: { id: from } });
});

it.each([
  ['a member with full access', 'emil', 'member', 403],
  ['an owner of the organization who is only a member', 'mira', 'member', 403],
  ['an administrator of the team', 'emil', 'admin', 200],
  ['an owner of the team', 'emil', 'owner', 200],
] as const)(
  'ZUG-08 AK4: with %s should decide who may take a board out of a team',
  async (_case, person, role, expected) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, person, role);
    const board = await createBoard(aylin, team);
    await aylin.request('PATCH', `/api/boards/${board}/access`, {
      body: { memberDefault: 'full' },
    });
    const client = await server.signIn(person);
    const before = await rightOf(client, board);

    const { status } = await move(client, board, { type: 'personal' });

    expect([before, status]).toEqual(['full', expected]);
  },
);

it('ZUG-08 AK4: with full access should let a member move a board between projects of its team', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await createBoard(aylin, team);
  await aylin.share(board, accountOf('emil'), 'full');

  const answers = await tryToMove(emil, board, { type: 'team', team, project });

  expect(answers).toEqual([200, 200]);
});

it.each(['admin', 'owner'] as const)(
  'ZUG-08 AK4: with the role %s in the old team should let somebody take a board to another team',
  async (role) => {
    const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
    await putMember(aylin, from, 'emil', role);
    await putMember(aylin, to, 'emil');
    const board = await createBoard(aylin, from);

    const answers = await tryToMove(emil, board, { type: 'team', team: to, project: null });

    const { place } = await aylin.get(`/api/boards/${board}`, boardDetailsSchema);
    expect(answers).toEqual([200, 200]);
    expect(place).toMatchObject({ type: 'team', team: { id: to } });
  },
);

it('ZUG-08 AK4: with the right to edit only should not let a member move a board between projects', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await createBoard(aylin, team);
  const before = await rightOf(emil, board);

  const answers = await tryToMove(emil, board, { type: 'team', team, project });

  expect([before, answers]).toEqual(['edit', [403, 403]]);
});

it('ZUG-08 AK4: with a guest in the other team should refuse the move, because guests create no boards there', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'guest');
  const board = await emil.createBoard();

  const answers = await tryToMove(emil, board, { type: 'team', team, project: null });

  const { place } = await emil.get(`/api/boards/${board}`, boardDetailsSchema);
  expect(answers).toEqual([403, 403]);
  expect(place).toMatchObject({ type: 'personal', owner: { id: accountOf('emil') } });
});

it('ZUG-08 AK5: with a board closed to members should keep it closed in another team and back again', async () => {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
  await putMember(aylin, from, 'emil');
  const board = await createBoard(aylin, from);
  await aylin.request('PATCH', `/api/boards/${board}/access`, { body: { memberDefault: 'none' } });

  await move(aylin, board, { type: 'team', team: to, project: null });
  await move(aylin, board, { type: 'team', team: from, project: null });

  const { memberDefault } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(memberDefault).toBe('none');
  expect(await rightOf(emil, board)).toBe('404');
});

it('ZUG-08 AK5: with a move to another team in question should name the default it brings along', async () => {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
  const board = await createBoard(aylin, from);
  await aylin.request('PATCH', `/api/boards/${board}/access`, { body: { memberDefault: 'view' } });

  const { body } = await aylin.request('POST', `/api/boards/${board}/place/preview`, {
    body: { type: 'team', team: to, project: null },
  });

  expect(placePreviewSchema.parse(body).memberDefault).toBe('view');
});

it('ZUG-08 AK5: with a closed board brought into a team as a member should keep full access to it', async () => {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(emil, 'New')];
  await putMember(emil, to, 'aylin');
  const board = await createBoard(aylin, from);
  await aylin.request('PATCH', `/api/boards/${board}/access`, { body: { memberDefault: 'none' } });

  const { status, body } = await move(aylin, board, { type: 'team', team: to, project: null });

  expect(status).toBe(200);
  expect(boardDetailsSchema.parse(body)).toMatchObject({
    right: 'full',
    place: { team: { id: to } },
  });
  const { memberDefault } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(memberDefault).toBe('none');
});

it('ZUG-08 AK5: with a personal board should offer editing for members and follow what is chosen', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await aylin.createBoard();
  const place = { type: 'team', team, project: null } as const;
  const previewOf = async (choice: PlaceChange) => {
    const { body } = await aylin.request('POST', `/api/boards/${board}/place/preview`, {
      body: choice,
    });
    const { memberDefault, gainCount } = placePreviewSchema.parse(body);
    return [memberDefault, gainCount];
  };
  const previews = [
    await previewOf(place),
    await previewOf({ ...place, memberDefault: 'none' }),
    await previewOf({ ...place, memberDefault: 'view' }),
  ];

  await move(aylin, board, { ...place, memberDefault: 'view' });

  expect(previews).toEqual([
    ['edit', 1],
    ['none', 0],
    ['view', 1],
  ]);
  expect(await rightOf(emil, board)).toBe('view');
});

it('ZUG-08 AK5: with another default chosen during a move should record both changes', async () => {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
  const board = await createBoard(aylin, from);

  await move(aylin, board, { type: 'team', team: to, project: null, memberDefault: 'view' });

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'before', 'after'])
    .where('target_id', '=', board)
    .execute();
  expect(events).toHaveLength(2);
  expect(events).toEqual(
    expect.arrayContaining([
      {
        action: 'board.place_changed',
        before: { type: 'team', id: from },
        after: { type: 'team', id: to },
      },
      { action: 'board.default_changed', before: 'edit', after: 'view' },
    ]),
  );
});

it('VWC-01 AK2: with a board moved from place to place should record where it was and where it is', async () => {
  const team = await createTeam(aylin);
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await aylin.createBoard();
  await move(aylin, board, { type: 'team', team, project: null });
  await move(aylin, board, { type: 'team', team, project });
  await move(aylin, board, { type: 'personal' });

  const events = await server.database
    .selectFrom('audit_event')
    .select(['before', 'after'])
    .where('action', '=', 'board.place_changed')
    .where('target_id', '=', board)
    .orderBy('happened_at')
    .execute();

  const own = { type: 'account', id: accountOf('aylin') };
  const [inTeam, inProject] = [
    { type: 'team', id: team },
    { type: 'project', id: project },
  ];
  expect(events).toEqual([
    { before: own, after: inTeam },
    { before: inTeam, after: inProject },
    { before: inProject, after: own },
  ]);
});

it('VWC-01 AK1: with a personal board moved into a team and out again should record every right that changes', async () => {
  const team = await createTeam(aylin);
  const board = await aylin.createBoard();
  await move(aylin, board, { type: 'team', team, project: null, memberDefault: 'edit' });
  await move(aylin, board, { type: 'personal' });

  const events = await server.database
    .selectFrom('audit_event')
    .select(['action', 'actor_id', 'before', 'after'])
    .where('target_id', '=', board)
    .orderBy('happened_at')
    .execute();

  const changesOf = (action: string) =>
    events.filter((event) => event.action === action).map(({ before, after }) => [before, after]);
  const own = (value: string | null) => ({ person: accountOf('aylin'), value });
  expect(new Set(events.map(({ actor_id: actor }) => actor))).toEqual(
    new Set([accountOf('aylin')]),
  );
  expect(changesOf('board.default_changed')).toEqual([
    ['none', 'edit'],
    ['edit', 'none'],
  ]);
  expect(changesOf('board.access_changed')).toEqual([
    [own(null), own('full')],
    [own('full'), own(null)],
  ]);
});

it('VWC-01 AK1: with a personal board moved into a team whose members get nothing should record no default', async () => {
  const team = await createTeam(aylin);
  const board = await aylin.createBoard();

  await move(aylin, board, { type: 'team', team, project: null, memberDefault: 'none' });

  const events = await server.database
    .selectFrom('audit_event')
    .select('action')
    .where('target_id', '=', board)
    .execute();
  expect(events.map(({ action }) => action).toSorted()).toEqual([
    'board.access_changed',
    'board.place_changed',
  ]);
});

it('VWC-01 AK2: with only another default chosen for the same place should not record a move', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);

  await move(aylin, board, { type: 'team', team, project: null, memberDefault: 'view' });

  const events = await server.database
    .selectFrom('audit_event')
    .select('action')
    .where('target_id', '=', board)
    .execute();
  expect(events).toEqual([{ action: 'board.default_changed' }]);
});

it('with a board moved while a member is removed should not block either side', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const boards = await Promise.all(Array.from({ length: 10 }, () => createBoard(aylin, team)));

  const results = await Promise.all([
    ...boards.map((board) => move(aylin, board, { type: 'personal' })),
    aylin.request('DELETE', memberPath(team, 'emil')),
  ]);

  expect(results.map(({ status }) => status)).toEqual([...boards.map(() => 200), 204]);
});

/** Holds back everybody who refers to the row, or wants to change it. */
const holding =
  (table: 'account' | 'board' | 'organization' | 'project', id: Id) => (lock: Database) =>
    lock.selectFrom(table).select('id').where('id', '=', id).forUpdate().execute();

/** Two requests that would create a board in the team and remove its creator. */
const creatingAndRemoving = (team: Id) =>
  [
    () =>
      emil.request('POST', '/api/boards', {
        headers: { 'idempotency-key': randomUUID() },
        body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
      }),
    () => aylin.request('DELETE', memberPath(team, 'emil')),
  ] as const;

it('ZUG-07 AK4: with somebody removed while a board they bring to the team is being created should take their access to it as well', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const { id: organization } = await server.database
    .selectFrom('organization')
    .select('id')
    .executeTakeFirstOrThrow();
  const [create, remove] = creatingAndRemoving(team);

  const [, removed] = await meetAtLock(
    server.database,
    holding('organization', organization),
    create,
    remove,
  );

  const { items } = await aylin.get(`/api/boards?team=${team}`, boardPageSchema);
  const [board] = items;
  expect(removed.status).toBe(204);
  expect(items).toHaveLength(1);
  expect(await rightOf(emil, board?.id ?? '')).toBe('404');
});

it('ZUG-07 AK4: with somebody removed just before they create a board in the team should not create it', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const other = await createBoard(aylin, team);
  const [create, remove] = creatingAndRemoving(team);

  const [removed, created] = await meetAtLock(
    server.database,
    holding('board', other),
    remove,
    create,
  );

  const { items } = await aylin.get(`/api/boards?team=${team}`, boardPageSchema);
  expect([removed.status, created.status]).toEqual([204, 404]);
  expect(items.map(({ id }) => id)).toEqual([other]);
});

it('ZUG-07 AK4: with somebody removed while they move a board into the team should take their access to it as well', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await emil.createBoard();

  const [moved, removed] = await meetAtLock(
    server.database,
    holding('account', accountOf('emil')),
    () => move(emil, board, { type: 'team', team, project: null }),
    () => aylin.request('DELETE', memberPath(team, 'emil')),
  );

  expect(removed.status).toBe(204);
  expect(moved.status).toBeLessThan(500);
  expect([await rightOf(emil, board), await rightOf(aylin, board)]).toEqual(['404', 'full']);
});

it('with somebody made a guest while they move a board into a team should not block either side', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await emil.createBoard();

  const [moved, changed] = await meetAtLock(
    server.database,
    holding('project', project),
    () => move(emil, board, { type: 'team', team, project }),
    () => makeGuest('emil'),
  );

  const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect([moved.status, changed.status]).toEqual([200, 204]);
  expect(members.find(({ person }) => person.id === accountOf('emil'))?.role).toBe('guest');
});

it.each([
  ['move', 'remove', 'demote'],
  ['move', 'demote', 'remove'],
  ['remove', 'move', 'demote'],
  ['remove', 'demote', 'move'],
  ['demote', 'move', 'remove'],
  ['demote', 'remove', 'move'],
] as const)(
  'with a board of the team moved, a member removed and made a guest at once (%s, %s, %s) should not block anybody',
  async (...order) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil');
    const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
    const board = await createBoard(aylin, team);
    const requests = {
      move: () => move(aylin, board, { type: 'team', team, project }),
      remove: () => aylin.request('DELETE', memberPath(team, 'emil')),
      demote: () => makeGuest('emil'),
    };

    const answers = await queueBehindLock(
      server.database,
      board,
      order.map((name) => requests[name]),
    );

    const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
    const expected = { move: 200, remove: 204, demote: 204 };
    expect(answers.map(({ status }) => status)).toEqual(order.map((name) => expected[name]));
    expect(members.map(({ person }) => person.id)).toEqual([accountOf('aylin')]);
  },
);

it('with an entry changed while its person is removed should not block either side', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const boards = [await createBoard(aylin, team), await createBoard(aylin, team)].toSorted();
  const [first = '', second = ''] = boards;
  for (const board of boards) await aylin.share(board, accountOf('emil'), 'full');

  const [removed, shared] = await meetAtLock(
    server.database,
    holding('board', first),
    () => aylin.request('DELETE', memberPath(team, 'emil')),
    () =>
      aylin.request('PUT', `/api/boards/${second}/access/${accountOf('emil')}`, {
        body: { right: 'view' },
      }),
  );

  expect(removed.status).toBe(204);
  expect(shared.status).toBeLessThan(300);
  expect(await rightOf(emil, second)).toBe('404');
});

// Inviting

const invite = (client: Client, board: Id, invitation: object) =>
  client.request('POST', `/api/boards/${board}/invitations`, { body: invitation });

it.each([
  ['the account', { person: accountOf('emil') }],
  ['the address, however it is written', { email: 'Emil@Example.org' }],
])('ZUG-05 AK1: with an invitation by %s should give access at once', async (_case, whom) => {
  const board = await aylin.createBoard();

  const { status, body } = await invite(aylin, board, { ...whom, right: 'comment' });

  expect(status).toBe(200);
  expect(body).toMatchObject({ person: { id: accountOf('emil') }, right: 'comment' });
  expect(await rightOf(emil, board)).toBe('comment');
});

it('ZUG-05 AK1, ZUS-08 AK2: with an invitation should tell the person where and by whom', async () => {
  const board = await aylin.createBoard('Plans');

  await invite(aylin, board, { person: accountOf('emil'), right: 'comment' });

  const { items } = await emil.get('/api/me/notifications', notificationPageSchema);
  expect(items).toMatchObject([
    { kind: 'invited', board: { id: board, name: 'Plans' }, by: { id: accountOf('aylin') } },
  ]);
});

it('ZUG-13 AK2: with a request should tell those who decide, and the person when it is allowed', async () => {
  const board = await aylin.createBoard('Plans');
  await ask(emil, 'POST', '/api/access-requests', { board });
  const kindsFor = async (client: Client) => {
    const { items } = await client.get('/api/me/notifications', notificationPageSchema);
    return items.map(({ kind, by }) => [kind, by?.id]);
  };
  await vi.waitUntil(async () => (await kindsFor(aylin)).length > 0);
  const { requests } = await aylin.get(
    `/api/boards/${board}/access-requests`,
    accessRequestsSchema,
  );

  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, {
    right: 'view',
  });

  expect([await kindsFor(aylin), await kindsFor(emil)]).toEqual([
    [['access_requested', accountOf('emil')]],
    [['access_answered', accountOf('aylin')]],
  ]);
});

/** Emil has made the board and keeps his entry for full access, whatever becomes of his account. */
async function boardOfFormerMember(
  change: () => Promise<unknown>,
  { owner = aylin, administrator }: { owner?: Client; administrator?: Person } = {},
): Promise<Id> {
  const team = await createTeam(owner);
  await putMember(owner, team, 'emil');
  if (administrator !== undefined) await putMember(owner, team, administrator, 'admin');
  const board = await createBoard(emil, team);
  await change();
  return board;
}

async function toldAbout(board: Id): Promise<Id[]> {
  const rows = await server.database
    .selectFrom('notification')
    .select('person_id')
    .where('kind', '=', 'access_requested')
    .where('board_id', '=', board)
    .execute();
  return rows.map((row) => row.person_id);
}

const emilAccount = `/api/organization/accounts/${accountOf('emil')}`;

it.each([
  ['has become a guest', () => ask(mira, 'PATCH', emilAccount, { role: 'guest' })],
  ['is blocked', () => ask(mira, 'PUT', `${emilAccount}/block`)],
])(
  'ZUG-13 AK2, ZUG-06 AK2: with a full entry of somebody who %s should tell the owner of the team instead',
  async (_case, change) => {
    // Could decide as well, but comes after the owner.
    const board = await boardOfFormerMember(change, { administrator: 'mira' });
    const jonas = await server.signIn('jonas');

    await ask(jonas, 'POST', '/api/access-requests', { board });

    await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
    expect(await toldAbout(board)).toEqual([accountOf('aylin')]);
  },
);

it('ZUG-13 AK2: with somebody else who has full access should tell them and not the former member', async () => {
  const board = await boardOfFormerMember(
    () => ask(mira, 'PATCH', emilAccount, { role: 'guest' }),
    { owner: mira },
  );
  await mira.share(board, accountOf('aylin'), 'full');
  const jonas = await server.signIn('jonas');

  await ask(jonas, 'POST', '/api/access-requests', { board });

  await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
  expect(await toldAbout(board)).toEqual([accountOf('aylin')]);
});

const blockAylin = () => ask(mira, 'PUT', `/api/organization/accounts/${accountOf('aylin')}/block`);

it('ZUG-13 AK2: with the only owner of the team blocked should tell its administrators', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'admin');
  const board = await createBoard(aylin, team);
  await blockAylin();
  const jonas = await server.signIn('jonas');

  await ask(jonas, 'POST', '/api/access-requests', { board });

  await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
  expect(await toldAbout(board)).toEqual([accountOf('emil')]);
  const { items } = await emil.get('/api/me/notifications', notificationPageSchema);
  expect(items).toMatchObject([
    { kind: 'access_requested', request: expect.any(String) as unknown },
  ]);
});

it('ZUG-13 AK2: with nobody in the team who can decide should tell the administration until there is somebody', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  await blockAylin();
  const shownTo = async (client: Client) =>
    (await client.get('/api/me/notifications', notificationPageSchema)).items;

  await ask(emil, 'POST', '/api/access-requests', { board });

  await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
  expect((await toldAbout(board)).toSorted()).toEqual(
    [accountOf('mira'), accountOf('jonas')].toSorted(),
  );
  const [shown, ...others] = await shownTo(mira);
  expect(others).toEqual([]);
  expect(shown).toMatchObject({
    kind: 'access_requested',
    board: { id: board, name: 'Plans' },
    by: { id: accountOf('emil') },
    teamWithoutOwner: team,
  });
  expect(shown).not.toHaveProperty('request');
  // They hear of the request, but the board stays closed to them.
  expect((await mira.request('GET', `/api/boards/${board}/document`)).status).toBe(403);
  await putMember(mira, team, 'lotte', 'guest');
  expect(await shownTo(mira)).toHaveLength(1);
  await putMember(mira, team, 'emil', 'owner');
  expect(await shownTo(mira)).toEqual([]);
});

it.each([
  [
    'the default for members',
    async (board: Id) => {
      await ask(aylin, 'PATCH', `/api/boards/${board}/access`, { memberDefault: 'full' });
    },
  ],
  [
    'the project',
    async (_board: Id, project: Id) => {
      const path = `/api/projects/${project}/access/${accountOf('emil')}`;
      await ask(aylin, 'PUT', path, { right: 'full' });
    },
  ],
])(
  'ZUG-13 AK2: with full access of a member only through %s should tell the member, not the administration',
  async (_case, give) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil');
    const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
    const board = await createBoard(aylin, team, project);
    await give(board, project);
    await blockAylin();
    const jonas = await server.signIn('jonas');

    await ask(jonas, 'POST', '/api/access-requests', { board });

    await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
    expect(await toldAbout(board)).toEqual([accountOf('emil')]);
    const { items } = await emil.get('/api/me/notifications', notificationPageSchema);
    expect(items).toMatchObject([
      { kind: 'access_requested', request: expect.any(String) as unknown },
    ]);
  },
);

const setRoleOfJonas = (role: string) =>
  ask(mira, 'PATCH', `/api/organization/accounts/${accountOf('jonas')}`, { role });

/** Jonas belongs to the administration, but not to the team. He may only view the board as an entry says. */
async function movedWithEntry(team: Id): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');
  const { status } = await move(aylin, board, { type: 'team', team, project: null });
  expect(status).toBe(200);
  return board;
}

async function promotedAfterEntry(team: Id): Promise<Id> {
  await setRoleOfJonas('member');
  const board = await createBoard(aylin, team);
  await aylin.share(board, accountOf('jonas'), 'view');
  await setRoleOfJonas('admin');
  return board;
}

it.each([
  ['on a board that moved to the team later', movedWithEntry],
  ['from before the person joined the administration', promotedAfterEntry],
])(
  'ZUG-13 AK2: with full access of the administration through a smaller entry %s should tell them as well as the member who can decide',
  async (_case, arrange) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil');
    const board = await arrange(team);
    await ask(aylin, 'PATCH', `/api/boards/${board}/access`, { memberDefault: 'full' });
    await blockAylin();
    const jonas = await server.signIn('jonas');

    await ask(lotte, 'POST', '/api/access-requests', { board });

    await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
    expect(await rightOf(jonas, board)).toBe('full');
    expect((await toldAbout(board)).toSorted()).toEqual(
      [accountOf('emil'), accountOf('jonas')].toSorted(),
    );
    const { items } = await jonas.get('/api/me/notifications', notificationPageSchema);
    expect(items).toMatchObject([
      { kind: 'access_requested', request: expect.any(String) as unknown },
    ]);
  },
);

it('ZUG-13 AK2: with only one of the administration able to decide should not tell the others that nobody can', async () => {
  const board = await movedWithEntry(await createTeam(aylin));
  await blockAylin();

  await ask(lotte, 'POST', '/api/access-requests', { board });

  await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
  expect(await toldAbout(board)).toEqual([accountOf('jonas')]);
});

it('ZUG-13 AK2: with a new member who can decide by default should not show the request to the administration any more', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  await ask(aylin, 'PATCH', `/api/boards/${board}/access`, { memberDefault: 'full' });
  await blockAylin();
  const shownTo = async (client: Client) =>
    (await client.get('/api/me/notifications', notificationPageSchema)).items;
  await ask(lotte, 'POST', '/api/access-requests', { board });
  await vi.waitUntil(async () => (await shownTo(mira)).length > 0);

  await putMember(mira, team, 'emil');

  expect(await shownTo(mira)).toEqual([]);
});

it('ZUG-13 AK2: with access given by a link meanwhile should not ask the administration any more', async () => {
  const team = await createTeam(aylin);
  const board = await createBoard(aylin, team);
  const { token } = await createLink(aylin, board);
  await blockAylin();
  const shownTo = async (client: Client) =>
    (await client.get('/api/me/notifications', notificationPageSchema)).items;
  await ask(emil, 'POST', '/api/access-requests', { board });
  await vi.waitUntil(async () => (await shownTo(mira)).length > 0);

  await acceptLink(emil, token);

  expect(await shownTo(mira)).toEqual([]);
});

it('ZUG-09 AK1, ZUG-13 AK2: with a personal board of somebody blocked should tell nobody, not even the administration', async () => {
  const [personal, team] = [await aylin.createBoard(), await createTeam(aylin)];
  const board = await createBoard(aylin, team);
  await blockAylin();

  await ask(emil, 'POST', '/api/access-requests', { board: personal });
  await ask(emil, 'POST', '/api/access-requests', { board });

  await vi.waitUntil(async () => (await toldAbout(board)).length > 0);
  expect(await toldAbout(personal)).toEqual([]);
});

it('ZUS-08 AK3: with requests for access switched off should tell only the others, and again once it is on', async () => {
  const jonas = await server.signIn('jonas');
  const { notifications } = (await jonas.get('/api/me', meSchema)).preferences;
  const choose = (isOn: boolean) =>
    ask(jonas, 'PATCH', '/api/me/preferences', {
      notifications: { ...notifications, access_requested: isOn },
    });
  const requestsFor = async (client: Client) =>
    (await client.get('/api/me/notifications', notificationPageSchema)).items
      .filter(({ kind }) => kind === 'access_requested')
      .map(({ board }) => board.id);
  /** Both decide about it, and both are told at the same moment. */
  const askForBoard = async () => {
    const board = await aylin.createBoard();
    for (const person of ['jonas', 'mira'] as const) {
      await aylin.share(board, accountOf(person), 'full');
    }
    await ask(emil, 'POST', '/api/access-requests', { board });
    await vi.waitUntil(async () => (await requestsFor(mira)).includes(board));
    return board;
  };
  await choose(false);
  await askForBoard();
  const silent = await requestsFor(jonas);
  await choose(true);

  const told = await askForBoard();

  expect(silent).toEqual([]);
  expect(await requestsFor(jonas)).toEqual([told]);
});

it('ZUG-05 AK3: with an invitation to less than the person may do should change nothing', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await createBoard(aylin, team);

  const { body } = await invite(aylin, board, { person: accountOf('emil'), right: 'view' });

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(body).toMatchObject({ right: 'edit' });
  expect(entries.map(({ person }) => person.id)).toEqual([accountOf('aylin')]);
  expect(await rightOf(emil, board)).toBe('edit');
});

it('ZUG-05 AK3: with an invitation for somebody who is banned should keep the ban', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'none');

  const { body } = await invite(aylin, board, { person: accountOf('emil'), right: 'full' });

  expect(body).toMatchObject({ right: 'none' });
  expect(await rightOf(emil, board)).toBe('404');
});

it('ZUG-05 AK3: with an invitation for somebody banned from the project should keep the ban', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const project = await ask(aylin, 'POST', `/api/teams/${team}/projects`, { name: 'Spring' });
  const board = await createBoard(aylin, team, project);
  await ask(aylin, 'PUT', `/api/projects/${project}/access/${accountOf('emil')}`, {
    right: 'none',
  });

  const { body } = await invite(aylin, board, { person: accountOf('emil'), right: 'full' });

  expect(body).toMatchObject({ right: 'none' });
  expect(await rightOf(emil, board)).toBe('404');
});

it('ZUG-05 AK3: with an invitation to less than an entry gives should keep the entry', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'full');

  const { body } = await invite(aylin, board, { person: accountOf('emil'), right: 'view' });

  expect(body).toMatchObject({ right: 'full' });
  expect(await rightOf(emil, board)).toBe('full');
});

it('ZUG-05 AK3: with an invitation to less than a role in the team gives should keep the right of the role', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'admin');
  const board = await createBoard(aylin, team);

  const { body } = await invite(aylin, board, { person: accountOf('emil'), right: 'view' });

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(body).toMatchObject({ right: 'full' });
  expect(entries.find(({ person }) => person.id === accountOf('emil'))).toMatchObject({
    ...{ right: 'full', source: 'team_role', entry: null },
  });
});

it('ZUG-05: with an address nobody in the organization has should say so', async () => {
  const board = await aylin.createBoard();

  const { status, body } = await invite(aylin, board, { email: 'a@example.org', right: 'view' });

  expect([status, body]).toMatchObject([400, { code: 'unknown_person' }]);
});

// Asking for access

it('ZUG-13 AK1: with a board that does not exist should answer the same as with one that does', async () => {
  const board = await aylin.createBoard();

  const answers = await Promise.all(
    [board, randomUUID()].map((asked) =>
      emil.request('POST', '/api/access-requests', { body: { board: asked } }),
    ),
  );

  expect(answers.map(({ status, body }) => [status, body])).toEqual([
    [202, undefined],
    [202, undefined],
  ]);
});

it('ZUG-13 AK2, AK3: with a request repeated should show it once and give access when allowed', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  await ask(emil, 'POST', '/api/access-requests', { board });
  const path = `/api/boards/${board}/access-requests`;
  const { requests } = await aylin.get(path, accessRequestsSchema);

  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, {
    right: 'comment',
  });

  expect(requests).toMatchObject([{ person: { id: accountOf('emil') } }]);
  expect(await rightOf(emil, board)).toBe('comment');
  expect(await aylin.get(path, accessRequestsSchema)).toEqual({ requests: [] });
});

it('ZUG-13 AK2: with a request should name it in the notification until somebody has answered', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'full');
  await ask(emil, 'POST', '/api/access-requests', { board });
  const jonas = await server.signIn('jonas');
  const told = async () => {
    const { items } = await jonas.get('/api/me/notifications', notificationPageSchema);
    return items.find(({ board: { id } }) => id === board);
  };
  await vi.waitUntil(async () => (await told()) !== undefined);
  const { requests } = await aylin.get(
    `/api/boards/${board}/access-requests`,
    accessRequestsSchema,
  );
  const open = await told();

  await ask(jonas, 'POST', `/api/access-requests/${open?.request ?? ''}/answer`, { right: 'view' });

  expect(open?.request).toBe(requests[0]?.id);
  expect(await rightOf(emil, board)).toBe('view');
  expect(await told()).not.toHaveProperty('request');
});

it('ZUG-13 AK2: with the request declined from the notification should leave the board closed and tell nobody', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  const listed = async (client: Client) =>
    (await client.get('/api/me/notifications', notificationPageSchema)).items.filter(
      (item) => item.board.id === board,
    );
  await vi.waitUntil(async () => (await listed(aylin)).length > 0);
  const [open] = await listed(aylin);

  await ask(aylin, 'POST', `/api/access-requests/${open?.request ?? ''}/answer`, { right: null });

  expect(await rightOf(emil, board)).toBe('404');
  expect((await listed(aylin))[0]).not.toHaveProperty('request');
  expect(await listed(emil)).toEqual([]);
});

it('ZUG-13 AK2: with the right to share lost or access given otherwise should offer no answer any more', async () => {
  const [lost, given] = [await aylin.createBoard(), await aylin.createBoard()];
  const jonas = await server.signIn('jonas');
  for (const board of [lost, given]) {
    await aylin.share(board, accountOf('jonas'), 'full');
    await ask(emil, 'POST', '/api/access-requests', { board });
  }
  const items = async () =>
    (await jonas.get('/api/me/notifications', notificationPageSchema)).items.filter(({ board }) =>
      [lost, given].includes(board.id),
    );
  await vi.waitUntil(async () => (await items()).length === 2);

  await aylin.share(lost, accountOf('jonas'), 'edit');
  await aylin.share(given, accountOf('emil'), 'view');

  expect((await items()).map(({ request }) => request)).toEqual([undefined, undefined]);
});

it('B8: with 20 requests in an hour should refuse more until the hour is over', async () => {
  const board = await aylin.createBoard();
  for (let count = 0; count < 20; count += 1) {
    await ask(emil, 'POST', '/api/access-requests', { board: randomUUID() });
  }

  const during = await emil.request('POST', '/api/access-requests', { body: { board } });

  server.advanceTime(61 * minute);
  const later = await emil.request('POST', '/api/access-requests', { body: { board } });
  expect([during.status, later.status]).toEqual([429, 202]);
});

it('ZUG-13 AK2: with a request declined should give nothing, tell the person nothing and be done', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  const path = `/api/boards/${board}/access-requests`;
  const { requests } = await aylin.get(path, accessRequestsSchema);

  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, { right: null });

  const { items } = await emil.get('/api/me/notifications', notificationPageSchema);
  expect(requests).toHaveLength(1);
  expect(await aylin.get(path, accessRequestsSchema)).toEqual({ requests: [] });
  expect(await rightOf(emil, board)).toBe('404');
  expect(items).toEqual([]);
});

it.each([
  ['no second one later the same day', 23 * hour, 0],
  ['another one the next day', day, 1],
])('ZUG-13 AK3: with a request declined should accept %s', async (_case, passed, open) => {
  const board = await aylin.createBoard();
  const path = `/api/boards/${board}/access-requests`;
  // A session ends before the day does.
  const passTime = async (milliseconds: number) => {
    server.advanceTime(milliseconds);
    [aylin, emil] = await Promise.all([server.signIn('aylin'), server.signIn('emil')]);
  };
  // To the start of a day, so that all of it lies ahead.
  await passTime(day - (Date.now() % day));
  await ask(emil, 'POST', '/api/access-requests', { board });
  const { requests } = await aylin.get(path, accessRequestsSchema);
  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, { right: null });
  await passTime(passed);

  await ask(emil, 'POST', '/api/access-requests', { board });

  const repeated = await aylin.get(path, accessRequestsSchema);
  expect(requests).toHaveLength(1);
  expect(repeated.requests).toHaveLength(open);
});

it('ZUG-13 AK2: with somebody who may not share should not let them answer', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  const { requests } = await aylin.get(
    `/api/boards/${board}/access-requests`,
    accessRequestsSchema,
  );

  const { status } = await emil.request(
    'POST',
    `/api/access-requests/${requests[0]?.id ?? ''}/answer`,
    { body: { right: 'full' } },
  );

  expect([status, await rightOf(emil, board)]).toEqual([404, '404']);
});

// The administration and teams

it('ZUG-07 AK2: with somebody made a guest while they get into a team should let them in as a guest at most', async () => {
  const team = await createTeam(aylin);
  // The change of the role waits here, just before it counts.
  const own = await emil.createBoard();

  const [demoted, added] = await meetAtLock(
    server.database,
    holding('board', own),
    () => makeGuest('emil'),
    () => putMember(aylin, team, 'emil', 'member'),
  );

  const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect([demoted.status, added.status]).toEqual([204, 400]);
  expect(members.map(({ person }) => person.id)).toEqual([accountOf('aylin')]);
});

it('ZUG-07 AK1: with somebody made a guest while they create a team should refuse the team', async () => {
  // The change of the role waits here, just before it counts.
  const own = await emil.createBoard();

  const [demoted, created] = await meetAtLock(
    server.database,
    holding('board', own),
    () => makeGuest('emil'),
    () =>
      emil.request('POST', '/api/teams', {
        body: { name: 'Workshop', color: 'ocean', sign: 'leaf' },
      }),
  );

  const { teams } = await emil.get('/api/teams', teamsSchema);
  expect([demoted.status, created.status]).toEqual([204, 403]);
  expect(teams).toEqual([]);
});

it('ZUG-07 AK3: with one owner made a guest while the other leaves should keep the other one', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'owner');
  const own = await emil.createBoard();

  const [demoted, left] = await meetAtLock(
    server.database,
    holding('board', own),
    () => makeGuest('emil'),
    () => aylin.request('DELETE', memberPath(team, 'aylin')),
  );

  const { members } = await aylin.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect(demoted.status).toBe(204);
  expect(left).toMatchObject({ status: 409, body: { code: 'last_owner' } });
  expect(members.find(({ role }) => role === 'owner')?.person.id).toBe(accountOf('aylin'));
});

it('ZUG-07 AK3: with one owner leaving while the other is made a guest should refuse the new role', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil', 'owner');
  // Leaving ends the entry at this board, so it waits here.
  const board = await createBoard(aylin, team);

  const [left, demoted] = await meetAtLock(
    server.database,
    holding('board', board),
    () => aylin.request('DELETE', memberPath(team, 'aylin')),
    () => makeGuest('emil'),
  );

  const { members } = await emil.get(`/api/teams/${team}/members`, teamMembersSchema);
  expect(left.status).toBe(204);
  expect(demoted).toMatchObject({ status: 409, body: { code: 'last_owner' } });
  expect(members).toMatchObject([{ person: { id: accountOf('emil') }, role: 'owner' }]);
});

it.each([
  [
    'a link',
    async (board: Id, jonas: Client) => {
      const { token } = await createLink(aylin, board, 'edit');
      await acceptLink(jonas, token);
    },
  ],
  [
    'a reason',
    (board: Id, jonas: Client) =>
      ask(jonas, 'POST', `/api/boards/${board}/reason`, { reason: 'security' }),
  ],
])(
  'ZUG-10 AK3, VWC-03 AK1: with an account on a board only through %s should block it after the change going on there',
  async (_way, getIn) => {
    const board = await createBoard(aylin, await createTeam(aylin));
    const jonas = await server.signIn('jonas');
    await getIn(board, jonas);

    // Whoever holds this lock has checked the right already and is about to write.
    const [blocked] = await queueBehindLock(server.database, board, [
      () => mira.request('PUT', `/api/organization/accounts/${accountOf('jonas')}/block`),
    ]);

    expect(blocked?.status).toBe(204);
    expect(await rightOf(jonas, board)).toBe('401');
  },
);

/** Emil has the board open as a member who may moderate, and is then made a guest. */
async function openedBeforeDemotion() {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'edit');
  const owner = await LiveConnection.join(aylin, board);
  const former = await LiveConnection.join(emil, board);
  await ask(mira, 'PATCH', `/api/organization/accounts/${accountOf('emil')}`, { role: 'guest' });
  return { board, owner, former };
}

it('ZUG-11 AK1: with a member made a guest while the board is open should not let them call everybody', async () => {
  const { owner, former } = await openedBeforeDemotion();
  const viewAt = (x: number) => ({ center: { x, y: 0 }, zoom: 1 });

  former.send({ type: 'summon', view: viewAt(7) });

  // Once the owner has called everybody twice, the call before that has been dealt with.
  for (const x of [1, 2]) {
    owner.send({ type: 'summon', view: viewAt(x) });
    await owner.next('summoned', ({ view }) => view.center.x === x);
  }
  expect(owner.of('summoned').map(({ view }) => view.center.x)).toEqual([1, 2]);
});

it('ZUG-11 AK1: with a member made a guest while the board is open should tell them of no more reports', async () => {
  const { board, owner, former } = await openedBeforeDemotion();
  const toldOf = (connection: LiveConnection) =>
    connection.of('changed').filter(({ area }) => area === 'reports').length;

  // The second notice proves that the first one has been dealt with.
  for (const count of [1, 2]) {
    server.app.get(Bus).tellBoard(board, { type: 'reports' });
    await owner.until('a notice', () => toldOf(owner) === count || undefined);
  }

  expect(toldOf(former)).toBe(0);
});

it('VWC-03 AK1: with the lost right of a blocked account noticed first should still say that the session is over', async () => {
  const board = await aylin.createBoard();
  const connection = await LiveConnection.join(aylin, board);
  const bus = server.app.get(Bus);
  // Hints can get lost.
  vi.spyOn(bus, 'tellSessions').mockReturnValue(undefined);
  await ask(mira, 'PUT', `/api/organization/accounts/${accountOf('aylin')}/block`);

  bus.tellBoard(board, { type: 'access' });

  expect((await connection.next('bye')).reason).toBe('signed_out');
});

it('VWC-03 AK2: with the only owner of a team should list it, but hand it over only once they are blocked', async () => {
  const [alone, shared] = [await createTeam(aylin, 'Alone'), await createTeam(aylin, 'Shared')];
  await putMember(aylin, alone, 'emil');
  await putMember(aylin, shared, 'emil', 'owner');
  const account = `/api/organization/accounts/${accountOf('aylin')}`;
  const { teams } = await mira.get(`${account}/belongings`, belongingsSchema);

  const { status } = await mira.request('POST', `${account}/handover`, {
    body: { team: alone, to: accountOf('emil') },
  });

  const { members } = await aylin.get(`/api/teams/${alone}/members`, teamMembersSchema);
  expect(teams).toMatchObject([
    { team: { id: alone, name: 'Alone' }, people: [{ id: accountOf('emil') }] },
  ]);
  expect(status).toBe(400);
  expect(members.find(({ person }) => person.id === accountOf('emil'))?.role).toBe('member');
});

it('VWC-03 AK2: with the only owner of a team blocked should hand the team over before deleting', async () => {
  offerDeletion(true);
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const account = `/api/organization/accounts/${accountOf('aylin')}`;
  await ask(mira, 'PUT', `${account}/block`);
  const refused = await orderDeletion(mira, accountOf('aylin'));

  await ask(mira, 'POST', `${account}/handover`, { team, to: accountOf('emil') });

  const allowed = await orderDeletion(mira, accountOf('aylin'));
  const { teams } = await emil.get('/api/teams', teamsSchema);
  expect(refused).toMatchObject({ status: 409, body: { code: 'last_owner' } });
  expect(allowed.status).toBe(200);
  expect(teams).toMatchObject([{ id: team, role: 'owner' }]);
});
