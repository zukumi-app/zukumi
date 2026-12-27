import { expect, type Page } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import {
  board,
  detailsOf,
  personalPlace,
  persons,
  problem,
  project,
  team,
  teamPlace,
  type MockApi,
} from '../mock-api.ts';
import { expectMark } from '../team-mark.ts';

const { mira, jonas, aylin } = persons;
const boardInTeam = board(1, { name: 'Price list', place: teamPlace() });

function answerTeam(api: MockApi, more = {}): MockApi {
  return api
    .boards(boardInTeam)
    .on('GET /api/teams', () => ({ body: { teams: [{ ...team, ...more }] } }))
    .on('GET /api/teams/*', () => ({ body: { ...team, ...more } }))
    .on('GET /api/teams/*/projects', () => ({ body: { projects: [project] } }))
    .on('GET /api/teams/*/members', () => ({
      body: {
        members: [
          { person: mira, role: 'owner' },
          { person: jonas, role: 'member' },
        ],
      },
    }));
}

async function openTeam(page: Page): Promise<void> {
  await page.goto(`/teams/${team.id}`);
  await expect(page.getByRole('heading', { name: team.name, level: 1 })).toBeVisible();
}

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
            ...{ isRead: false, board: { id: boardInTeam.id, name: boardInTeam.name } },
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
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body.place)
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
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body.place)
    .toEqual({ type: 'team', team: team.id, project: null });
});

test('ZUG-07 AK4: with a member to remove should first name what ends as well', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('GET /api/teams/*/members/*/leaving', () => ({
    body: { boards: [{ id: boardInTeam.id, name: 'Price list', right: 'full' }], projects: [] },
  }));
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'Members' }).click();

  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();

  const question = quietPage.getByRole('group', { name: /Remove Jonas Perlich from the team/ });
  await expect(question).toContainText('This access ends as well: Price list');
  expect(api.requests.some(({ method }) => method === 'DELETE')).toBe(false);
});

test('ZUG-07 AK3: with the last owner leaving should say what is needed first', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members/*/leaving', () => ({ body: { boards: [], projects: [] } }))
    .on('DELETE /api/teams/*/members/*', () => problem(409, 'last_owner'));
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'Members' }).click();
  await quietPage.getByRole('button', { name: 'Leave team' }).click();

  await quietPage.getByRole('group').getByRole('button', { name: 'Leave team' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('at least one owner');
});

test('ZUG-07 AK3: with nobody chosen should not offer to add a member until somebody is', async ({
  quietPage,
  api,
}) => {
  answerTeam(api);
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'Members' }).click();
  const add = quietPage.getByRole('button', { name: 'Add', exact: true });
  await expect(quietPage.getByLabel('Add a member')).toBeVisible();
  await expect(add).toHaveCount(0);

  await quietPage.getByLabel('Add a member').click();
  await quietPage.getByRole('option', { name: 'Aylin Torun' }).click();

  await expect(add).toBeVisible();
});

for (const [left, others, focused] of [
  ['somebody left to choose', [], 'the choice'],
  ['everybody added', [aylin], 'the list'],
] as const) {
  test(`BAR-04 AK3, ZUG-07 AK3: with a member added and ${left} should move the focus to ${focused}`, async ({
    quietPage,
    api,
  }) => {
    const members: unknown[] = [mira, ...others].map((person) => ({ person, role: 'member' }));
    answerTeam(api)
      .on('GET /api/teams/*/members', () => ({ body: { members } }))
      .on('PUT /api/teams/*/members/*', () => {
        members.push({ person: jonas, role: 'member' });
        return { status: 204 };
      });
    await openTeam(quietPage);
    await quietPage.getByRole('button', { name: 'Members' }).click();
    await quietPage.getByLabel('Add a member').click();
    await quietPage.getByRole('option', { name: 'Jonas Perlich' }).click();

    await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

    const places = {
      'the choice': quietPage.getByLabel('Add a member'),
      'the list': quietPage.getByRole('list', { name: 'Members' }),
    };
    await expect(places[focused]).toBeFocused();
  });
}

const many = Array.from({ length: 30 }, (_, index) => ({
  ...jonas,
  id: `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
  name: `Person ${String(index).padStart(2, '0')}`,
}));

test('ZUG-07 AK3: with a role refused at the end of a long list should show why at once', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: {
        members: [
          { person: mira, role: 'owner' },
          ...many.map((person) => ({ person, role: 'member' })),
        ],
      },
    }))
    .on('PUT /api/teams/*/members/*', () => problem(403, 'forbidden'));
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'Members' }).click();

  await selectOption(quietPage, 'Role of Person 29', 'Admin');

  await expect(quietPage.getByRole('alert')).toBeInViewport({ ratio: 1 });
});

test('ZUG-08 AK2: with access refused at the end of a long list should show why at once', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: { members: many.map((person) => ({ person, role: 'member' })) },
    }))
    .on('GET /api/projects/*/access', () => ({ body: { entries: [] } }))
    .on('PUT /api/projects/*/access/*', () => problem(403, 'forbidden'));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  await quietPage.getByRole('button', { name: 'Edit project' }).click();

  await selectOption(quietPage, 'Access for Person 29', 'Can view');

  await expect(quietPage.getByRole('alert')).toBeInViewport({ ratio: 1 });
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
  await expect(quietPage.getByRole('navigation', { name: 'Projects' })).toHaveCount(0);

  await quietPage.getByRole('button', { name: 'Leave team' }).click();

  await expect(quietPage.getByRole('group', { name: /Leave the team/ })).toBeVisible();
  expect(api.requests.some(({ path }) => /\/(members|projects)$/.test(path))).toBe(false);
});

for (const [role, count] of [
  ['admin', 1],
  ['member', 0],
] as const) {
  test(`ZUG-08 AK2: with the role ${role} should offer to delete a project ${String(count)} times`, async ({
    quietPage,
    api,
  }) => {
    answerTeam(api, { role }).on('GET /api/projects/*/access', () => ({
      body: { entries: [{ person: jonas, right: 'none' }] },
    }));
    api.signedInAs('member');
    await quietPage.goto(`/teams/${team.id}?project=${project.id}`);

    await quietPage.getByRole('button', { name: 'Edit project' }).click();

    await expect(quietPage.getByRole('button', { name: 'Rename' })).toBeVisible();
    await expect(quietPage.getByRole('button', { name: 'Delete project' })).toHaveCount(count);
  });
}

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
        memberDefault: body.memberDefault ?? 'edit',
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

test('ZUG-12 AK1: with a board of a team should first say what the team may do', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('GET /api/boards/*/access', () => ({
    body: { memberDefault: 'edit', memberCount: 2, entries: [] },
  }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Price list' }).click();

  await expect(quietPage.getByRole('dialog')).toContainText(
    `Everyone in the team ${team.name} can edit.`,
  );
});

test('ZUG-12 AK2: with rights from everywhere should say next to each person where theirs comes from', async ({
  quietPage,
  api,
}) => {
  const sources = [
    ['administration', 'full', 'Administration'],
    ['team_role', 'full', 'Owner or admin of the team'],
    ['board_entry', 'edit', 'Added to this board'],
    ['project_entry', 'view', 'Added to the project'],
    ['link', 'comment', 'Joined with a link'],
    ['board_entry', 'none', 'Kept out, even with a link'],
  ] as const;
  const names = sources.map((_source, index) => `Person ${String(index)}`);
  answerTeam(api).on('GET /api/boards/*/access', () => ({
    body: {
      ...{ memberDefault: 'edit', memberCount: 2 },
      entries: sources.map(([source, right], index) => ({
        person: { ...jonas, id: jonas.id.replace(/..$/, `9${String(index)}`), name: names[index] },
        ...{ right, source, entry: source === 'board_entry' ? right : null },
      })),
    },
  }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Price list' }).click();

  const list = quietPage.getByRole('list', { name: 'People with access' });
  for (const [index, [, , text]] of sources.entries()) {
    const row = list.getByRole('listitem').filter({ hasText: names[index] ?? '' });
    await expect(row).toContainText(text);
  }
});

test('ZUG-12 AK1: with a team and single people should name both before anything else', async ({
  quietPage,
  api,
}) => {
  const single = { right: 'comment', source: 'board_entry', entry: 'comment' };
  answerTeam(api).on('GET /api/boards/*/access', () => ({
    body: {
      ...{ memberDefault: 'edit', memberCount: 2 },
      entries: [
        { person: jonas, ...single },
        { person: aylin, ...single },
      ],
    },
  }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Share Price list' }).click();

  await expect(quietPage.getByRole('dialog').getByRole('paragraph').first()).toHaveText(
    `Everyone in the team ${team.name} can edit. 2 people are listed individually.`,
  );
});

test('ZUG-10 AK5: with a board of another team should ask the administration for a reason', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/boards/*', () => ({
      body: {
        ...{ id: boardInTeam.id, name: 'Price list', place: teamPlace() },
        ...{ right: 'none', needsReason: true },
      },
    }))
    .on('POST /api/boards/*/reason', () => ({ status: 204 }));
  await quietPage.goto(`/boards/${String(boardInTeam.id)}`);
  await selectOption(quietPage, 'Reason', 'Security incident');

  await quietPage.getByRole('button', { name: 'Open board' }).click();

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body)
    .toEqual({ reason: 'security' });
});

test('ZUG-13 AK1: with a board without access should let the person ask for it', async ({
  quietPage,
  api,
}) => {
  api.on('POST /api/access-requests', () => ({ status: 202 }));
  await quietPage.goto(`/boards/${String(boardInTeam.id)}`);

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
