import { expect } from '@playwright/test';
import { selectOption, test } from '../fixtures.ts';
import { problem, project, team } from '../mock-api.ts';
import {
  mira,
  jonas,
  aylin,
  boardInTeam,
  answerTeam,
  openTeam,
  many,
  holdFirst,
} from '../support/teams.ts';

test('ZUG-07 AK4: with a member to remove should first name what ends as well', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('GET /api/teams/*/members/*/leaving', () => ({
    body: {
      boards: [{ id: boardInTeam['id'], name: 'Price list', right: 'full' }],
      projects: [],
      staying: [{ id: boardInTeam['id'], name: 'Opening hours', right: 'edit' }],
    },
  }));
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'Members' }).click();

  await quietPage.getByRole('button', { name: 'Remove Jonas Perlich' }).click();

  const question = quietPage.getByRole('group', { name: /Remove Jonas Perlich from the team/ });
  await expect(question).toContainText('This access ends as well: Price list');
  await expect(question).toContainText('Access through a link stays: Opening hours');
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

test('ZUG-07 AK3: with a guest of the organisation added should make them a guest and offer nothing else', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: { members: [{ person: mira, role: 'owner' }], guests: [jonas.id] },
    }))
    .on('PUT /api/teams/*/members/*', () => ({ status: 204 }));
  await openTeam(quietPage);
  await quietPage.getByRole('button', { name: 'Members' }).click();
  await quietPage.getByLabel('Add a member').click();
  await quietPage.getByRole('option', { name: 'Jonas Perlich' }).click();

  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();

  await quietPage.getByRole('combobox', { name: 'Role of Jonas Perlich' }).click();
  await expect(quietPage.getByRole('option')).toHaveText(['Guest']);
  expect(api.requests.filter(({ method }) => method === 'PUT').map(({ body }) => body)).toEqual([
    { role: 'guest' },
  ]);
});

test('ZUG-08 AK2: with full access given to a guest of the team should show that they can edit', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: { members: [{ person: jonas, role: 'guest' }] },
    }))
    .on('GET /api/projects/*/access', () => ({
      body: { entries: [{ person: jonas, right: 'full' }] },
    }))
    .on('PUT /api/projects/*/access/*', () => ({ status: 204 }));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  await quietPage.getByRole('button', { name: 'Edit project' }).click();
  const access = quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' });
  await expect(access).toHaveText('Can edit');

  await access.click();

  await expect(quietPage.getByRole('option', { name: 'Can view' })).toBeVisible();
  await expect(quietPage.getByRole('option', { name: 'Full access' })).toHaveCount(0);

  const change = quietPage.waitForRequest((request) => request.method() === 'PUT');
  await quietPage.getByRole('option', { name: 'Can view' }).click();

  expect(new URL((await change).url()).searchParams.get('before')).toBe('full');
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

test('ZUG-07 AK3: with two roles changed in a row on a slow server should show and save both', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: {
        members: [
          { person: mira, role: 'owner' },
          { person: jonas, role: 'member' },
          { person: aylin, role: 'member' },
        ],
      },
    }))
    .on('PUT /api/teams/*/members/*', () => ({ status: 204 }));
  await openTeam(quietPage);
  const letGo = await holdFirst(quietPage, '**/members/*');
  await quietPage.getByRole('button', { name: 'Members' }).click();

  await selectOption(quietPage, 'Role of Jonas Perlich', 'Admin');
  await selectOption(quietPage, 'Role of Aylin Torun', 'Guest');

  const roleOf = (name: string) => quietPage.getByRole('combobox', { name: `Role of ${name}` });
  await expect(roleOf('Jonas Perlich')).toHaveText('Admin');
  await expect(roleOf('Aylin Torun')).toHaveText('Guest');
  await expect(quietPage.getByText('Saving …')).toHaveCount(2);
  // Otherwise the role could arrive last and bring the person back.
  await expect(quietPage.getByRole('button', { name: 'Remove Aylin Torun' })).toBeDisabled();
  letGo();
  await expect
    .poll(() => api.requests.filter(({ method }) => method === 'PUT').map(({ body }) => body))
    .toEqual([{ role: 'admin' }, { role: 'guest' }]);
  await expect(quietPage.getByText('Saving …')).toHaveCount(0);
  await expect(roleOf('Aylin Torun')).toHaveText('Guest');
});

test('ZUG-08 AK2: with access for two people changed in a row on a slow server should show and save both', async ({
  quietPage,
  api,
}) => {
  const [first, second] = many;
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: { members: [first, second].map((person) => ({ person, role: 'member' })) },
    }))
    .on('GET /api/projects/*/access', () => ({ body: { entries: [] } }))
    .on('PUT /api/projects/*/access/*', () => ({ status: 204 }));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  const letGo = await holdFirst(quietPage, '**/access/*');
  await quietPage.getByRole('button', { name: 'Edit project' }).click();

  await selectOption(quietPage, 'Access for Person 00', 'Can view');
  await selectOption(quietPage, 'Access for Person 01', 'Can edit');

  const accessOf = (name: string) =>
    quietPage.getByRole('combobox', { name: `Access for ${name}` });
  await expect(accessOf('Person 00')).toHaveText('Can view');
  await expect(accessOf('Person 01')).toHaveText('Can edit');
  await expect(quietPage.getByText('Saving …')).toHaveCount(2);
  letGo();
  await expect
    .poll(() => api.requests.filter(({ method }) => method === 'PUT').map(({ body }) => body))
    .toEqual([{ right: 'view' }, { right: 'edit' }]);
  await expect(quietPage.getByText('Saving …')).toHaveCount(0);
  await expect(accessOf('Person 01')).toHaveText('Can edit');
});

test('ZUG-07 AK3: with a role refused after the list has been closed should still say so', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('PUT /api/teams/*/members/*', () => problem(403, 'forbidden'));
  await openTeam(quietPage);
  const letGo = await holdFirst(quietPage, '**/members/*');
  await quietPage.getByRole('button', { name: 'Members' }).click();
  await selectOption(quietPage, 'Role of Jonas Perlich', 'Admin');
  await quietPage.keyboard.press('Escape');
  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  await expect(quietPage.getByText('Saving …')).toBeVisible();

  letGo();

  await expect(quietPage.getByText('You do not have permission to do this.')).toBeVisible();
});

test('ZUG-08 AK2: with access refused after the project has been closed should still say so', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/projects/*/access', () => ({ body: { entries: [] } }))
    .on('PUT /api/projects/*/access/*', () => problem(403, 'forbidden'));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  const letGo = await holdFirst(quietPage, '**/access/*');
  await quietPage.getByRole('button', { name: 'Edit project' }).click();
  await selectOption(quietPage, 'Access for Jonas Perlich', 'Can view');
  await quietPage.keyboard.press('Escape');
  await expect(quietPage.getByRole('dialog')).toHaveCount(0);

  letGo();

  await expect(quietPage.getByText('You do not have permission to do this.')).toBeVisible();
});

test('ZUG-08 AK2: with the access of a project impossible to load should offer to try again', async ({
  quietPage,
  api,
}) => {
  answerTeam(api).on('GET /api/projects/*/access', () => problem(503, 'unavailable'));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  await quietPage.getByRole('button', { name: 'Edit project' }).click();
  const dialog = quietPage.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('Zukumi is not available.');
  api.on('GET /api/projects/*/access', () => ({ body: { entries: [] } }));

  await dialog.getByRole('button', { name: 'Try again' }).click();

  await expect(dialog.getByRole('combobox', { name: 'Access for Jonas Perlich' })).toBeVisible();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('ZUG-08 AK2: with access still being saved should not delete the project before that', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/projects/*/access', () => ({ body: { entries: [] } }))
    .on('PUT /api/projects/*/access/*', () => ({ status: 204 }))
    .on('DELETE /api/projects/*', () => ({ status: 204 }));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  const letGo = await holdFirst(quietPage, '**/access/*');
  await quietPage.getByRole('button', { name: 'Edit project' }).click();
  await selectOption(quietPage, 'Access for Jonas Perlich', 'Can view');
  await quietPage.getByRole('button', { name: 'Delete project' }).click();
  const erase = quietPage.getByRole('group').getByRole('button', { name: 'Delete project' });
  await expect(erase).toBeDisabled();
  await erase.click({ force: true });
  expect(api.requests.some(({ method }) => method === 'DELETE')).toBe(false);

  letGo();

  await expect(erase).toBeEnabled();
  await erase.click();
  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
});

test('ZUG-07 AK3: with the next person chosen while one is being added should keep that choice', async ({
  quietPage,
  api,
}) => {
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: { members: [{ person: mira, role: 'owner' }] },
    }))
    .on('PUT /api/teams/*/members/*', () => ({ status: 204 }));
  await openTeam(quietPage);
  const letGo = await holdFirst(quietPage, '**/members/*');
  await quietPage.getByRole('button', { name: 'Members' }).click();
  const choice = quietPage.getByLabel('Add a member');
  await choice.click();
  await quietPage.getByRole('option', { name: 'Jonas Perlich' }).click();
  await quietPage.getByRole('button', { name: 'Add', exact: true }).click();
  await choice.click();
  await quietPage.getByRole('option', { name: 'Aylin Torun' }).click();

  letGo();

  await expect(quietPage.getByRole('button', { name: 'Remove Jonas Perlich' })).toBeVisible();
  await expect(choice).toHaveText('Aylin Torun');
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

test('ZUG-10: with access to a project somebody else has changed meanwhile should say so and show what applies now', async ({
  quietPage,
  api,
}) => {
  const [first] = many;
  let right = 'view';
  answerTeam(api)
    .on('GET /api/teams/*/members', () => ({
      body: { members: [{ person: first, role: 'member' }] },
    }))
    .on('GET /api/projects/*/access', () => ({ body: { entries: [{ person: first, right }] } }))
    .on('DELETE /api/projects/*/access/*', () => problem(412, 'version_mismatch'));
  await quietPage.goto(`/teams/${team.id}?project=${project.id}`);
  await quietPage.getByRole('button', { name: 'Edit project' }).click();
  const access = quietPage.getByRole('combobox', { name: 'Access for Person 00' });
  await expect(access).toHaveText('Can view');
  right = 'none';
  const asked = quietPage.waitForRequest((request) => request.method() === 'DELETE');

  await selectOption(quietPage, 'Access for Person 00', 'Same as the team');

  expect(new URL((await asked).url()).searchParams.get('before')).toBe('view');
  await expect(quietPage.getByRole('alert')).toContainText('changed the access to this project');
  await expect(access).toHaveText('No access');
});
