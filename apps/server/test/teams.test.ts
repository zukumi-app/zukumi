import {
  auditPageSchema,
  projectAccessSchema,
  teamLeavingSchema,
  teamMembersSchema,
  teamsSchema,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { acceptLink, createLink } from './support/guests.ts';
import { accountOf } from './support/server.ts';
import {
  server,
  mira,
  aylin,
  emil,
  lotte,
  ask,
  createTeam,
  memberPath,
  putMember,
  createBoard,
  rightOf,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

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

  expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([204, 409]);
});

it.each([
  ['the owner', () => aylin],
  ['the administration', () => mira],
])('ZUG-07 AK3: with %s taking the last owner down should refuse it', async (...[, client]) => {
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
  expect(results.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([204, 409]);
  expect(members.filter(({ role }) => role === 'owner')).toHaveLength(1);
});

it.each([
  ['a member', 'member', ['lotte', 'guest'], 403],
  ['an administrator taking an owner down', 'admin', ['aylin', 'member'], 403],
  ['an administrator adding a guest', 'admin', ['lotte', 'guest'], 204],
  ['an administrator making a guest a member', 'admin', ['lotte', 'member'], 400],
] as const)(
  'with %s should answer to a change of members',
  async (...[, own, [whom, role], expected]) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil', own);

    const { status } = await putMember(emil, team, whom, role);

    expect(status).toBe(expected);
  },
);

it.each([
  ['who may change the members', 'admin', ['lotte']],
  ['who may not', 'member', []],
] as const)(
  'ZUG-07 AK3: with somebody %s should answer who can only be a guest',
  async (_case, role, expected) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'emil', role);

    const { guests } = await emil.get(`/api/teams/${team}/members`, teamMembersSchema);

    expect(guests).toEqual(expected.map(accountOf));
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
    staying: [],
  });
  expect(members.map(({ person }) => person.id)).toEqual([accountOf('aylin')]);
  expect(entries).toEqual([]);
  expect(await rightOf(emil, board)).toBe('404');
});

it('ZUG-07 AK4: with links used should say before which boards stay open, and be right about it', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const [both, onlyLink, onlyEntry, banned] = [
    await createBoard(aylin, team),
    await createBoard(aylin, team),
    await createBoard(aylin, team),
    await createBoard(aylin, team),
  ];
  for (const board of [both, onlyLink, banned]) {
    const { token } = await createLink(aylin, board, 'comment');
    await acceptLink(emil, token);
  }
  await aylin.share(both, accountOf('emil'), 'edit');
  await aylin.share(onlyEntry, accountOf('emil'), 'edit');
  await aylin.share(banned, accountOf('emil'), 'none');
  const before = await aylin.get(`${memberPath(team, 'emil')}/leaving`, teamLeavingSchema);

  await ask(aylin, 'DELETE', memberPath(team, 'emil'));

  const after = await Promise.all(
    [both, onlyLink, onlyEntry, banned].map((board) => rightOf(emil, board)),
  );
  expect(before.boards.map(({ id, right }) => [id, right])).toEqual([[onlyEntry, 'edit']]);
  expect(new Map(before.staying.map(({ id, right }) => [id, right]))).toEqual(
    new Map([
      [both, 'comment'],
      [onlyLink, 'comment'],
    ]),
  );
  expect(after).toEqual(['comment', 'comment', '404', '404']);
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

  expect(toGuest).toEqual({
    boards: [{ id: board, name: 'Plans', right: 'view' }],
    projects: [],
    staying: [],
  });
  expect(toOwner.projects).toEqual([{ id: project, name: 'Spring', right: 'view' }]);
});
