import { expect } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { board, detailsOf, project, team, teamPlace } from '../mock-api.ts';
import { expectMark } from '../team-mark.ts';
import { aylin, boardInTeam, answerTeam, openTeam } from '../support/teams.ts';

test('ZUG-07 AK1: with "New team" should create one with colour and sign and open it', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('POST /api/teams', () => ({ status: 201, body: team }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'New team' }).click();
  await quietPage.getByLabel('Name').fill(team.name);
  await quietPage.getByRole('button', { name: 'Berry' }).click();
  await quietPage.getByRole('button', { name: 'Leaf' }).click();

  await quietPage.getByRole('button', { name: 'Create team' }).click();

  await expect(quietPage).toHaveURL(`/teams/${team.id}`);
  expect(api.requests.find(({ method }) => method === 'POST')?.body).toEqual({
    name: team.name,
    color: 'berry',
    sign: 'leaf',
    icon: null,
  });
});

test('ZUG-13 AK2: with a request nobody can answer should lead the administration to the team, without letting them in', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/me/notifications/unread', () => ({ body: { unread: 1 } }))
    .on('GET /api/me/notifications', () => ({
      body: {
        items: [
          {
            ...{ id: crypto.randomUUID(), kind: 'access_requested', at: new Date().toISOString() },
            ...{ isRead: false, board: { id: boardInTeam['id'], name: boardInTeam['name'] } },
            ...{ target: {}, by: aylin, teamWithoutOwner: team.id },
          },
        ],
        unread: 1,
        next: null,
      },
    }))
    .on('PUT /api/me/notifications/read', () => ({ body: { unread: 0 } }));
  await quietPage.goto('/');
  await quietPage
    .getByRole('banner')
    .getByRole('button', { name: /settings and sign out/ })
    .click();
  await quietPage.getByRole('button', { name: /^Notifications/ }).click();
  const list = quietPage.getByRole('dialog', { name: 'Notifications' });
  const entry = list.getByRole('button', { name: /^Aylin Torun asks for access to “Price list”/ });
  await expect(entry).toContainText('nobody in the team can decide. Give the team an owner.');
  await expect(list.getByRole('button', { name: 'Allow' })).toHaveCount(0);

  await entry.click();

  await expect(quietPage).toHaveURL(`/teams/${team.id}`);
});

test('ZUG-07 AK2: with a board of a team should name the team on its card', async ({
  quietPage,
  api,
}) => {
  answerTeam(api);

  await quietPage.goto('/');

  await expect(quietPage.getByRole('article')).toContainText(team.name);
  await expect(quietPage.getByRole('link', { name: team.name, exact: true })).toBeVisible();
});

test('ZUG-07 AK2: with a team should show its colour and sign in the navigation and on the card', async ({
  quietPage,
  api,
}) => {
  answerTeam(api);
  await quietPage.goto('/');

  const link = quietPage.getByRole('link', { name: team.name, exact: true });

  await expectMark(link, 'berry', 'leaf');
  await expectMark(quietPage.getByRole('article'), 'berry', 'leaf');
});

test('BRD-02 AK2: with a project open should create a board there', async ({ quietPage, api }) => {
  const created = board(50, { place: teamPlace(project) });
  answerTeam(api)
    .on('POST /api/boards', () => ({ status: 201, body: detailsOf(created) }))
    .on('GET /api/boards/*', () => ({ body: detailsOf(created) }));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);

  await quietPage.getByRole('button', { name: 'New board' }).click();

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body['place'])
    .toEqual({ type: 'team', team: team.id, project: project.id });
});

test('BRD-02 AK2: with a team open but no project should create a board in the team', async ({
  quietPage,
  api,
}) => {
  const created = board(50, { place: teamPlace() });
  answerTeam(api)
    .on('POST /api/boards', () => ({ status: 201, body: detailsOf(created) }))
    .on('GET /api/boards/*', () => ({ body: detailsOf(created) }));
  await openTeam(quietPage);

  await quietPage.getByRole('button', { name: 'New board' }).click();

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body['place'])
    .toEqual({ type: 'team', team: team.id, project: null });
});

test('ZUG-07 AK4: with a guest of the organisation should offer leaving but no list of members', async ({
  quietPage,
  api,
}) => {
  answerTeam(api, { role: 'guest' }).on('GET /api/teams/*/members/*/leaving', () => ({
    body: { boards: [], projects: [] },
  }));
  api.signedInAs('guest');
  await openTeam(quietPage);
  await expect(quietPage.getByRole('button', { name: 'Members' })).toHaveCount(0);
  await expect(quietPage.getByRole('group', { name: 'Projects' })).toHaveCount(0);

  await quietPage.getByRole('button', { name: 'Leave team' }).click();

  await expect(quietPage.getByRole('group', { name: /Leave the team/ })).toBeVisible();
  expect(api.requests.some(({ path }) => /\/(members|projects)$/.test(path))).toBe(false);
});

test('ZUG-13 AK1: with a board without access should let the person ask for it', async ({
  quietPage,
  api,
}) => {
  api.on('POST /api/access-requests', () => ({ status: 202 }));
  await quietPage.goto(`/boards/${String(boardInTeam['id'])}`);

  await quietPage.getByRole('button', { name: 'Ask for access' }).click();

  await expect(quietPage.getByText('If the board exists')).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with a team on a narrow ${colorScheme} page should have no violation`, async ({
    quietPage,
    api,
  }) => {
    answerTeam(api);
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await openTeam(quietPage);

    await quietPage.getByRole('button', { name: 'Members' }).click();

    await expect(quietPage.getByRole('list', { name: 'Members' })).toBeVisible();
    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
  });
}
