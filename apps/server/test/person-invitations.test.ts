import { accessListSchema, notificationPageSchema } from '@zukumi/model/service';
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
  invite,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

it.each([
  ['the account', { person: accountOf('emil') }],
  ['the address, however it is written', { email: 'Emil@Example.org' }],
])('ZUG-05 AK1: with an invitation by %s should give access at once', async (...[, whom]) => {
  const board = await aylin.createBoard();

  const { status, body } = await invite(aylin, board, { ...whom, right: 'comment' });

  expect(status).toBe(200);
  expect(body).toMatchObject({ person: { id: accountOf('emil') }, right: 'comment' });
  expect(await rightOf(emil, board)).toBe('comment');
});

it('ZUG-05 AK1: with an address that two accounts have should give neither of them access', async () => {
  const board = await aylin.createBoard();
  await server.database
    .updateTable('account')
    .set({ email: 'emil@example.org' })
    .where('id', '=', accountOf('lotte'))
    .execute();

  const { status, body } = await invite(aylin, board, {
    email: 'emil@example.org',
    right: 'edit',
  });

  const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
  expect(status).toBe(400);
  expect(body).toMatchObject({ code: 'unknown_person' });
  expect(entries.map(({ person }) => person.id)).toEqual([accountOf('aylin')]);
});

it('ZUG-05 AK1, ZUS-08 AK2: with an invitation should tell the person where and by whom', async () => {
  const board = await aylin.createBoard('Plans');

  await invite(aylin, board, { person: accountOf('emil'), right: 'comment' });

  const { items } = await emil.get('/api/me/notifications', notificationPageSchema);
  expect(items).toMatchObject([
    { kind: 'invited', board: { id: board, name: 'Plans' }, by: { id: accountOf('aylin') } },
  ]);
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
