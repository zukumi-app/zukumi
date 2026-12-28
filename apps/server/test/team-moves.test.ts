import { randomUUID } from 'node:crypto';
import { limits, type Id } from '@zukumi/model';
import { boardDetailsSchema, placePreviewSchema, placePreviewsSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLink, joinedGuest } from './support/guests.ts';
import { countWaiting } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  server,
  aylin,
  emil,
  lotte,
  ask,
  createTeam,
  putMember,
  createBoard,
  rightOf,
  move,
  twoTeams,
  boardFrom,
  placeFor,
  readersOf,
  tryToMove,
  holding,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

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

it('BRD-04 AK3: with several boards to move should name for each who gains access, without moving any', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const [closed, open] = [await aylin.createBoard(), await aylin.createBoard()];
  await aylin.share(open, accountOf('emil'), 'view');
  const place = { type: 'team', team, project: null } as const;

  const { status, body } = await aylin.request('POST', '/api/boards/place/preview', {
    body: { boards: [closed, open], place },
  });

  const { previews } = placePreviewsSchema.parse(body);
  expect(status).toBe(200);
  expect(previews.map(({ board }) => board)).toEqual([closed, open]);
  expect(previews.map(({ preview }) => preview?.gain.map(({ id }) => id))).toEqual([
    [accountOf('emil')],
    [],
  ]);
  expect(await rightOf(emil, closed)).toBe('404');
});

it('BRD-04 AK3: with boards the person may not take away should say so for these alone', async () => {
  const team = await createTeam(aylin);
  await putMember(aylin, team, 'emil');
  const [own, ofTeam, foreign] = [
    await emil.createBoard(),
    await createBoard(aylin, team),
    await aylin.createBoard(),
  ];
  const boards = [own, ofTeam, foreign, randomUUID()];

  const { body } = await emil.request('POST', '/api/boards/place/preview', {
    body: { boards, place: { type: 'team', team, project: null } },
  });

  const { previews } = placePreviewsSchema.parse(body);
  // A board of others and one that does not exist look the same.
  expect(previews.map(({ preview }) => preview === null)).toEqual([false, true, true, true]);
});

it('BRD-04 AK3: with boards from different places should say for each what a preview of it alone says', async () => {
  const [from, to] = [await createTeam(aylin, 'Old'), await createTeam(aylin, 'New')];
  await putMember(aylin, from, 'emil');
  await putMember(aylin, to, 'jonas');
  const [personal, ofOther, alreadyThere] = [
    await aylin.createBoard(),
    await createBoard(aylin, from),
    await createBoard(aylin, to),
  ];
  await aylin.share(personal, accountOf('emil'), 'view');
  const boards = [personal, ofOther, alreadyThere];
  const place = { type: 'team', team: to, project: null } as const;
  const alone = await Promise.all(
    boards.map(async (board) => {
      const { body } = await aylin.request('POST', `/api/boards/${board}/place/preview`, {
        body: place,
      });
      return { board, preview: placePreviewSchema.parse(body) };
    }),
  );

  const { body } = await aylin.request('POST', '/api/boards/place/preview', {
    body: { boards, place },
  });

  expect(placePreviewsSchema.parse(body).previews).toEqual(alone);
  expect(alone.map(({ preview: { gainCount, loseCount } }) => [gainCount, loseCount])).toEqual([
    [1, 0],
    [1, 1],
    [0, 0],
  ]);
});

it('BRD-04 AK3: with boards that somebody is changing should answer without waiting for them', async () => {
  const team = await createTeam(aylin);
  const board = await aylin.createBoard();
  const place = { type: 'team', team, project: null } as const;

  const status = await server.database.transaction().execute(async (lock) => {
    await holding('board', board)(lock);
    const answer = aylin.request('POST', '/api/boards/place/preview', {
      body: { boards: [board], place },
    });
    const waiting = vi.waitUntil(async () => (await countWaiting(lock)) > 0, 10_000);
    return Promise.race([answer.then((given) => given.status), waiting.then(() => 'waits')]);
  });

  expect(status).toBe(200);
});

it.each([
  ['a personal board', 'a team'],
  ['a personal board', 'a project'],
  ['a board of another team', 'a team'],
  ['a board of another team', 'a project'],
  ['a board of another team', 'the personal area'],
  ['a board of a project', 'a team'],
])(
  'BRD-04 AK3: with %s moved to %s should have named exactly those who gain or lose access',
  async (source, target) => {
    const teams = await twoTeams(source);
    const board = await boardFrom(source, teams);
    const { token } = await createLink(aylin, board, 'view');
    const guest = await joinedGuest(server.url, token);
    const place = placeFor(target, teams);
    const jonas = await server.signIn('jonas');
    const readers = (): Promise<Id[]> => readersOf(board, { aylin, emil, jonas, lotte });
    const { body } = await aylin.request('POST', '/api/boards/place/preview', {
      body: { boards: [board], place },
    });
    const before = await readers();

    await move(aylin, board, place);

    const after = await readers();
    const preview = placePreviewsSchema.parse(body).previews[0]?.preview;
    expect(preview?.gain.map(({ id }) => id).toSorted()).toEqual(
      after.filter((id) => !before.includes(id)).toSorted(),
    );
    expect(preview?.lose.map(({ id }) => id).toSorted()).toEqual(
      before.filter((id) => !after.includes(id)).toSorted(),
    );
    expect(await rightOf(guest, board)).toBe('view');
  },
);

it('BRD-04 AK3: with a team of others as the target should allow none of the boards', async () => {
  const foreign = await createTeam(emil);
  const boards = [await aylin.createBoard(), await aylin.createBoard()];

  const { body } = await aylin.request('POST', '/api/boards/place/preview', {
    body: { boards, place: { type: 'team', team: foreign, project: null } },
  });

  expect(placePreviewsSchema.parse(body).previews).toEqual(
    boards.map((board) => ({ board, preview: null })),
  );
});

it('BRD-04 AK3: with more boards than may be moved at once should refuse the preview', async () => {
  const boards = Array.from({ length: limits.boardsAtOnce + 1 }, () => randomUUID());

  const { status } = await aylin.request('POST', '/api/boards/place/preview', {
    body: { boards, place: { type: 'personal' } },
  });

  expect(status).toBe(400);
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
  async (...[, person, role, expected]) => {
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
