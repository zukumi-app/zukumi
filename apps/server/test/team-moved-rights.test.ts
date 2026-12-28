import {
  accessListSchema,
  boardDetailsSchema,
  placePreviewSchema,
  type PlaceChange,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { accountOf } from './support/server.ts';
import {
  server,
  aylin,
  emil,
  ask,
  createTeam,
  putMember,
  createBoard,
  rightOf,
  move,
  tryToMove,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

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
