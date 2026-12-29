import { randomUUID } from 'node:crypto';
import { limits, type Id } from '@zukumi/model';
import {
  accessListSchema,
  boardDetailsSchema,
  boardPageSchema,
  foundBoardSchema,
  problemSchema,
  projectsSchema,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Bus } from '../src/bus/bus.ts';
import { Sessions } from '../src/identity/sessions.ts';
import type { Client } from './support/client.ts';
import { acceptLink, createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { queueBehindLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  minute,
  server,
  mira,
  aylin,
  emil,
  lotte,
  ask,
  createTeam,
  putMember,
  createBoard,
  rightOf,
  openedBeforeDemotion,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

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

  expect(access).toMatchObject({ memberDefault: 'edit', memberCount: 0 });
  expect(
    access.entries.map(({ person, right, source, entry }) => [person.name, right, source, entry]),
  ).toEqual([
    ['Aylin Torun', 'full', 'team_role', 'full'],
    ['Emil Brandstetter', 'none', 'board_entry', 'none'],
    ['Jonas Perlich', 'full', 'administration', null],
    ['Lotte Winkelried', 'view', 'project_entry', null],
  ]);
});

it('ZUG-12 AK1, AK2: with an account that only came by a link should list it until the link ends', async () => {
  const board = await aylin.createBoard();
  const { link, token } = await createLink(aylin, board, 'edit');
  await acceptLink(emil, token);
  await joinedGuest(server.url, token);
  const path = `/api/boards/${board}/access`;
  const { entries } = await aylin.get(path, accessListSchema);

  await ask(aylin, 'DELETE', `/api/boards/${board}/links/${link.id}`);

  const after = await aylin.get(path, accessListSchema);
  const [, listed] = entries;
  expect(entries.map(({ person }) => person.name)).toEqual(['Aylin Torun', 'Emil Brandstetter']);
  expect(listed).toMatchObject({ right: 'edit', source: 'link', entry: null });
  expect(after.entries.map(({ person }) => person.name)).toEqual(['Aylin Torun']);
});

it('ZUG-12 AK2: with a link that gives a member no more than the team should only count them', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const board = await createBoard(aylin, team);
  const { token } = await createLink(aylin, board, 'view');
  await acceptLink(emil, token);

  const access = await aylin.get(`/api/boards/${board}/access`, accessListSchema);

  expect(access.memberCount).toBe(1);
  expect(access.entries.map(({ person }) => person.name)).toEqual(['Aylin Torun']);
});

it.each(['member', 'guest'] as const)(
  'ZUG-12 AK2: with the administration as a %s of the team should list its full access',
  async (role) => {
    const team = await createTeam(aylin);
    await putMember(aylin, team, 'mira', role);
    const board = await createBoard(aylin, team);
    const path = `/api/boards/${board}/access`;
    await ask(aylin, 'PATCH', path, { memberDefault: 'none' });

    const { memberCount, entries } = await aylin.get(path, accessListSchema);

    const listed = entries.find(({ person }) => person.id === accountOf('mira'));
    expect(listed).toMatchObject({ right: 'full', source: 'administration', entry: null });
    expect(memberCount).toBe(0);
  },
);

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
      Array.from(Array(limits.projectsPerTeam - 1).keys(), (index) => ({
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
      Array.from(Array(limits.projectsPerTeam).keys(), (index) => ({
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
  async (...[, getIn]) => {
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
