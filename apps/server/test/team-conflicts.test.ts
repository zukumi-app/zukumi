import { limits } from '@zukumi/model';
import { boardPageSchema, teamMembersSchema, teamsSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Client } from './support/client.ts';
import { meetAtLock, queueBehindLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  server,
  mira,
  aylin,
  emil,
  ask,
  createTeam,
  memberPath,
  makeGuest,
  putMember,
  createBoard,
  rightOf,
  move,
  holding,
  blockAylin,
  creatingAndRemoving,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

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

it.each([
  ['blocked', 'aylin', () => blockAylin()],
  [
    'no longer an administrator of the organization',
    'jonas',
    () =>
      ask(mira, 'PATCH', `/api/organization/accounts/${accountOf('jonas')}`, { role: 'member' }),
  ],
] as const)(
  'ZUG-07 AK4: with somebody %s while they wait to add a member should add nobody',
  async (_case, person, change) => {
    const team = await createTeam(aylin);
    const actor = await server.signIn(person);

    const [added] = await meetAtLock<unknown>(
      server.database,
      holding('team', team),
      () => putMember(actor, team, 'emil'),
      change,
    );

    const members = await server.database
      .selectFrom('team_member')
      .select('account_id')
      .where('team_id', '=', team)
      .execute();
    expect(added).toMatchObject({ status: 404 });
    expect(members).toEqual([{ account_id: accountOf('aylin') }]);
  },
);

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

it('B8: with room for one more team and two people creating one should refuse the second', async () => {
  const { id: organization } = await server.database
    .selectFrom('organization')
    .select('id')
    .executeTakeFirstOrThrow();
  const count = async () => {
    const teams = await server.database.selectFrom('team').select('id').execute();
    return teams.length;
  };
  await sql`
    insert into team (id, organization_id, name, color, sign, created_at)
    select gen_random_uuid(), ${organization}::uuid, 'Workshop', 'berry', 'leaf', now()
    from generate_series(1, ${limits.teamsPerOrganization - 1 - (await count())}::int)
  `.execute(server.database);
  const create = (client: Client) => () =>
    client.request('POST', '/api/teams', {
      body: { name: 'Club', color: 'ocean', sign: 'leaf' },
    });

  const answers = await meetAtLock(
    server.database,
    holding('organization', organization),
    create(aylin),
    create(emil),
  );

  expect(answers.map(({ status }) => status)).toEqual([201, 507]);
  expect(await count()).toBe(limits.teamsPerOrganization);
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
