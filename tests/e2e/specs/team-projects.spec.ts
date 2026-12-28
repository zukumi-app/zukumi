import { expect } from '@playwright/test';
import { selectOption, test } from '../fixtures.ts';
import { board, detailsOf, personalPlace, problem, project, team, teamPlace } from '../mock-api.ts';
import { mira, jonas, aylin, boardInTeam, answerTeam, openTeam } from '../support/teams.ts';

test('ZUG-08 AK6: with as many projects as a team can have should say so and who can make room', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('POST /api/teams/*/projects', () => problem(507, 'quota_exceeded'));
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'New project' }).click();
  await quietPage.getByLabel('Name of the project').fill('One more');

  await quietPage.getByRole('button', { name: 'Create project' }).click();

  await expect(quietPage.getByRole('alert')).toHaveText(
    'This team already has 200 projects, more are not possible. Owners and admins of the team can delete projects that nobody needs any more.',
  );
  await expect(quietPage.getByLabel('Name of the project')).toHaveValue('One more');
});

test('ZUG-08 AK1: with a board dragged to a project should move it at once if nobody gains access', async ({
  quietPage,
  api,
}) => {
  const moved = { ...boardInTeam, place: teamPlace(project) };
  answerTeam(api)
    .on('POST /api/boards/*/place/preview', () => ({
      body: { gain: [], lose: [], gainCount: 0, loseCount: 0, memberDefault: 'edit' },
    }))
    .on('PUT /api/boards/*/place', () => ({ body: detailsOf(moved) }));
  await openTeam(quietPage);

  await quietPage
    .getByRole('link', { name: 'Price list' })
    .dragTo(quietPage.getByRole('link', { name: project.name }));

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'PUT')?.body)
    .toEqual({ type: 'team', team: team.id, project: project.id });
});

test('ZUG-08 AK1: with a board dragged to a project that gives somebody access should ask first', async ({
  quietPage,
  api,
}) => {
  const moved = { ...boardInTeam, place: teamPlace(project) };
  answerTeam(api)
    .on('POST /api/boards/*/place/preview', () => ({
      body: { gain: [aylin], lose: [], gainCount: 1, loseCount: 0, memberDefault: 'edit' },
    }))
    .on('PUT /api/boards/*/place', () => ({ body: detailsOf(moved) }));
  await openTeam(quietPage);

  await quietPage
    .getByRole('link', { name: 'Price list' })
    .dragTo(quietPage.getByRole('link', { name: project.name }));

  await expect(quietPage.getByRole('dialog')).toContainText('1 person gains access: Aylin Torun');
  expect(api.requests.some(({ method }) => method === 'PUT')).toBe(false);
});

test('ZUG-08 AK1: with another project chosen in the menu should move the board there', async ({
  quietPage,
  api,
}) => {
  const autumn = { id: '00000000-0000-4000-8000-000000000311', name: 'Autumn sale' };
  const moved = board(1, { place: { ...teamPlace(), project: autumn } });
  answerTeam(api)
    .boards(board(1, { name: 'Price list', place: teamPlace(project) }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [project, autumn] } }))
    .on('POST /api/boards/*/place/preview', () => ({
      body: { gain: [], lose: [], gainCount: 0, loseCount: 0, memberDefault: 'edit' },
    }))
    .on('PUT /api/boards/*/place', () => ({ body: detailsOf(moved) }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Price list' }).click();
  await quietPage.getByRole('menuitem', { name: 'Move', exact: true }).click();
  await selectOption(quietPage, 'Project', autumn.name);

  await quietPage.getByRole('button', { name: 'Move board' }).click();

  await expect(quietPage.getByText('“Price list” was moved.')).toBeVisible();
  expect(api.requests.find(({ method }) => method === 'PUT')?.body).toEqual({
    type: 'team',
    team: team.id,
    project: autumn.id,
  });
});

test('ZUG-09 AK2, BRD-04 AK2: with another place chosen should name who gains and who loses access', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .boards(board(2, { place: personalPlace(mira) }))
    .on('POST /api/boards/*/place/preview', () => ({
      body: { gain: [jonas], lose: [aylin], gainCount: 1, loseCount: 1, memberDefault: 'edit' },
    }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 2' }).click();
  await quietPage.getByRole('menuitem', { name: 'Move', exact: true }).click();

  await selectOption(quietPage, 'Place', team.name);

  const dialog = quietPage.getByRole('dialog');
  await expect(dialog).toContainText('1 person gains access: Jonas Perlich');
  await expect(dialog).toContainText('1 person loses access: Aylin Torun');
  expect(api.requests.some(({ method }) => method === 'PUT')).toBe(false);
});

test('ZUG-10 AK5: with a visit for the administration should offer neither copy nor favourite in the overview', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).boards(board(2, { place: teamPlace(), right: 'edit', isVisit: true }), board(3));

  await quietPage.goto('/');

  await expect(quietPage.getByRole('button', { name: 'More actions for Board 3' })).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'More actions for Board 2' })).toHaveCount(0);
  await expect(quietPage.getByRole('button', { name: 'Add Board 3 to favourites' })).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Add Board 2 to favourites' })).toHaveCount(0);
});

test('ZUG-09: with a personal board of somebody else should not offer to move it', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).boards(board(2, { place: personalPlace(aylin) }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'More actions for Board 2' }).click();

  await expect(quietPage.getByRole('menuitem')).toHaveText([
    'Rename',
    'Duplicate',
    'Move to trash',
  ]);
});

test('ZUG-08 AK1: with full access as a simple member should offer only the projects of the team', async ({
  quietPage,
  api,
}) => {
  answerTeam(api, { role: 'member' });
  api.signedInAs('member');
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Price list' }).click();

  await quietPage.getByRole('menuitem', { name: 'Move', exact: true }).click();

  await expect(quietPage.getByRole('combobox', { name: 'Project' })).toBeVisible();
  await expect(quietPage.getByRole('combobox', { name: 'Place' })).toHaveCount(0);
});

test('BRD-04 AK2: with another access for members chosen should calculate again and move with it', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .boards(board(2, { place: personalPlace(mira) }))
    .on('POST /api/boards/*/place/preview', ({ body }) => ({
      body: {
        gain: [],
        lose: [],
        gainCount: 0,
        loseCount: 0,
        memberDefault: body['memberDefault'] ?? 'edit',
      },
    }))
    .on('PUT /api/boards/*/place', () => ({ body: detailsOf(board(2, { place: teamPlace() })) }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'More actions for Board 2' }).click();
  await quietPage.getByRole('menuitem', { name: 'Move', exact: true }).click();
  await selectOption(quietPage, 'Place', team.name);
  const members = quietPage.getByRole('combobox', { name: 'Access for members of the team' });
  await expect(members).toHaveText('Can edit');
  await selectOption(quietPage, 'Access for members of the team', 'Can view');

  await quietPage.getByRole('button', { name: 'Move board' }).click();

  await expect(quietPage.getByText('“Board 2” was moved.')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  expect(api.requests.find(({ method }) => method === 'PUT')?.body).toEqual({
    type: 'team',
    team: team.id,
    project: null,
    memberDefault: 'view',
  });
});
