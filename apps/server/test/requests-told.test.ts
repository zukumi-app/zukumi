import type { Id } from '@zukumi/model';
import { accessRequestsSchema, meSchema, notificationPageSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Client } from './support/client.ts';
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
  putMember,
  createBoard,
  rightOf,
  boardOfFormerMember,
  toldAbout,
  emilAccount,
  blockAylin,
  movedWithEntry,
  promotedAfterEntry,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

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

it.each([
  ['has become a guest', () => ask(mira, 'PATCH', emilAccount, { role: 'guest' })],
  ['is blocked', () => ask(mira, 'PUT', `${emilAccount}/block`)],
])(
  'ZUG-13 AK2, ZUG-06 AK2: with a full entry of somebody who %s should tell the owner of the team instead',
  async (...[, change]) => {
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
    async (...[, project]: [Id, Id]) => {
      const path = `/api/projects/${project}/access/${accountOf('emil')}`;
      await ask(aylin, 'PUT', path, { right: 'full' });
    },
  ],
])(
  'ZUG-13 AK2: with full access of a member only through %s should tell the member, not the administration',
  async (...[, give]) => {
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

it.each([
  ['on a board that moved to the team later', movedWithEntry],
  ['from before the person joined the administration', promotedAfterEntry],
])(
  'ZUG-13 AK2: with full access of the administration through a smaller entry %s should tell them as well as the member who can decide',
  async (...[, arrange]) => {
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
