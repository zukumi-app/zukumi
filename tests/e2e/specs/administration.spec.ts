import { expect, type Page } from '@playwright/test';
import { accountDeletion } from '../../../packages/model/src/account-deletion.ts';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { persons, problem, type MockApi } from '../mock-api.ts';

const { mira, jonas, aylin } = persons;
const deletionAt = '2026-12-24T12:00:00.000Z';

function account(person: typeof mira | typeof jonas | typeof aylin, role: string, more = {}) {
  return {
    person,
    email: `${person.name.split(' ')[0]?.toLowerCase() ?? ''}@example.org`,
    role,
    state: 'active',
    deletionAt: null,
    ...more,
  };
}

const organization = {
  name: 'Werkhof',
  defaultLanguage: 'en',
  allowedDomains: [],
  allowsGuests: true,
  longestLinkDays: 90,
  highestLinkRight: 'edit',
  retention: { trashDays: 30, deletedObjectDays: 30, automaticVersionDays: 30 },
  quotas: { boardObjects: 20_000, boardMegabytes: 500, organizationMegabytes: 20_480 },
  version: 3,
  longerLinks: 0,
};

function answerAccounts(api: MockApi, more = {}, linksOnOtherBoards = 0): void {
  const items = [account(aylin, 'member', more), account(jonas, 'admin'), account(mira, 'owner')];
  api
    .on('GET /api/organization/accounts', () => ({ body: { items, next: null } }))
    .on('GET /api/organization/accounts/*/belongings', () => ({
      body: {
        teams: [],
        personalBoards: 2,
        sharedBoards: [{ board: mira.id, people: [jonas], lastUsedMonth: '2025-11' }],
        boardsUsedByOthers: 1,
        linksOnOtherBoards,
      },
    }));
}

async function openAccount(page: Page, name: string): Promise<void> {
  await page.goto('/administration');
  await page.getByRole('button', { name }).click();
}

test('VWC-03 AK1: with "Block account" should block it and offer the way back', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api);
  api.on('PUT /api/organization/accounts/*/block', () => ({ status: 204 }));
  await openAccount(quietPage, 'Aylin Torun');

  await quietPage.getByRole('button', { name: 'Block account' }).click();

  const dialog = quietPage.getByRole('dialog', { name: 'Aylin Torun' });
  await expect(dialog.getByRole('button', { name: 'Unblock account' })).toBeFocused();
  await expect(dialog.getByRole('status').first()).toHaveText('Blocked');
});

test('VWC-05 AK1: with an account blocked for more than 12 months should ask for a decision in the list', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, { state: 'blocked', isBlockedForLong: true });

  await quietPage.goto('/administration');

  await expect(
    quietPage.getByText(
      '1 account has been blocked for more than 12 months. Decide whether it is still needed.',
    ),
  ).toBeVisible();
  const entry = (name: string) => quietPage.getByRole('listitem').filter({ hasText: name });
  await expect(entry('Aylin Torun')).toContainText('Blocked for more than 12 months');
  await expect(entry('Jonas Perlich')).not.toContainText('12 months');
});

test('VWC-05 AK1: with an account blocked only recently should ask for nothing', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, { state: 'blocked', isBlockedForLong: false });

  await quietPage.goto('/administration');

  const entry = quietPage.getByRole('listitem').filter({ hasText: 'Aylin Torun' });
  await expect(entry).toContainText('Blocked');
  await expect(quietPage.getByText('12 months')).toHaveCount(0);
});

test('VWC-03 AK4: with links on boards of others should leave them alone unless somebody asks for it', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, {}, 2);
  api.on('PUT /api/organization/accounts/*/block', () => ({ status: 204 }));
  await openAccount(quietPage, 'Aylin Torun');
  const dialog = quietPage.getByRole('dialog', { name: 'Aylin Torun' });
  const offer = dialog.getByRole('switch', { name: /^Also revoke 2 links/ });
  await expect(offer).not.toBeChecked();

  await dialog.getByRole('button', { name: 'Block account' }).click();

  await expect(dialog.getByRole('status').first()).toHaveText('Blocked');
  await expect(
    dialog.getByText('2 links created by this person on boards of others'),
  ).toBeVisible();
  expect(api.requests.filter(({ path }) => path.endsWith('/links'))).toEqual([]);
});

test('VWC-03 AK4: with the links chosen as well should revoke them once the account is blocked', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, {}, 2);
  api
    .on('PUT /api/organization/accounts/*/block', () => ({ status: 204 }))
    .on('DELETE /api/organization/accounts/*/links', () => ({ status: 204 }));
  await openAccount(quietPage, 'Aylin Torun');
  const dialog = quietPage.getByRole('dialog', { name: 'Aylin Torun' });
  await dialog.getByRole('switch', { name: /^Also revoke 2 links/ }).click();

  await dialog.getByRole('button', { name: 'Block account' }).click();

  const changes = () =>
    api.requests
      .filter(({ method }) => method !== 'GET')
      .map(({ method, path }) => [method, path.replace(/^.*\//, '')]);
  await expect.poll(changes).toEqual([
    ['PUT', 'block'],
    ['DELETE', 'links'],
  ]);
});

test('VWC-03 AK2, VWC-04 AK4: with a blocked account should hand a board over without its name', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, { state: 'blocked' });
  api.on('POST /api/organization/accounts/*/handover', () => ({ status: 204 }));
  await openAccount(quietPage, 'Aylin Torun');
  await selectOption(quietPage, 'New owner', 'Jonas Perlich');

  await quietPage.getByRole('button', { name: 'Hand over' }).click();

  await expect(quietPage.getByText('Jonas Perlich is now the owner.')).toBeVisible();
  const request = api.requests.find(({ path }) => path.endsWith('/handover'));
  expect(request?.body).toEqual({ board: mira.id, to: jonas.id });
});

if (accountDeletion.isOffered) {
  test('VWC-04 AK3: with a deletion should first say what goes, what stays and until when', async ({
    quietPage,
    api,
  }) => {
    answerAccounts(api);
    await openAccount(quietPage, 'Aylin Torun');

    await quietPage.getByRole('button', { name: 'Delete account' }).click();

    const group = quietPage.getByRole('group', { name: /take the deletion back until/ });
    await expect(group).toContainText('all personal boards are deleted');
    await expect(group).toContainText('2 personal boards are lost for good');
    await expect(group).toContainText('Contributions to shared boards stay');
    await expect(group).toContainText(
      'The name may remain in texts written by others, and in backups until these expire.',
    );
    await expect(group.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(api.requests.some(({ path }) => path.endsWith('/deletion'))).toBe(false);
  });

  test('VWC-04 AK3: with an ordered deletion should offer to take it back', async ({
    quietPage,
    api,
  }) => {
    answerAccounts(api);
    api.on('POST /api/organization/accounts/*/deletion', () => ({ body: { deletionAt } }));
    await openAccount(quietPage, 'Aylin Torun');
    await quietPage.getByRole('button', { name: 'Delete account' }).click();

    const confirm = quietPage.getByRole('button', { name: 'Delete account now' });
    await expect(confirm).toBeDisabled();
    await quietPage.getByRole('checkbox', { name: 'Also delete the board others use' }).check();
    await confirm.click();

    await expect(quietPage.getByRole('button', { name: 'Take deletion back' })).toBeVisible();
    await expect(quietPage.getByRole('heading', { name: 'Delete account' })).toBeFocused();
  });
} else {
  test('VWC-04 AK3: with nothing that deletes accounts should not offer it, but blocking and the data', async ({
    quietPage,
    api,
  }) => {
    answerAccounts(api);

    await openAccount(quietPage, 'Aylin Torun');

    const dialog = quietPage.getByRole('dialog', { name: 'Aylin Torun' });
    await expect(dialog.getByRole('button', { name: 'Block account' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Download data' })).toBeVisible();
    await expect(dialog.getByText('Delete account')).toHaveCount(0);
  });

  test('VWC-04 AK3: with an open order from before should name no date and take it back', async ({
    quietPage,
    api,
  }) => {
    answerAccounts(api, { state: 'deleting', deletionAt });
    api.on('DELETE /api/organization/accounts/*/deletion', () => ({ status: 204 }));
    await openAccount(quietPage, 'Aylin Torun');
    const dialog = quietPage.getByRole('dialog', { name: 'Aylin Torun' });
    await expect(dialog.getByRole('status').first()).toHaveText('Blocked, deletion ordered');
    await expect(dialog).not.toContainText('2026');

    await dialog.getByRole('button', { name: 'Take deletion back' }).click();

    await expect(dialog.getByRole('status').first()).toHaveText('Blocked');
    await expect(dialog.getByRole('button', { name: 'Unblock account' })).toBeFocused();
    await expect(dialog.getByText('Delete account')).toHaveCount(0);
  });
}

test('VWC-03 AK3: with the last owner should say why the role stays', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, { role: 'owner' });
  api.on('PATCH /api/organization/accounts/*', () => problem(409, 'last_owner'));
  await openAccount(quietPage, 'Aylin Torun');

  await selectOption(quietPage, 'Role', 'Member');

  await expect(quietPage.getByRole('alert')).toContainText('needs at least one owner');
  await expect(quietPage.getByRole('combobox', { name: 'Role' })).toHaveText('Owner');
});

test('VWC-02 AK1: with a wrong number should name the limits and send nothing', async ({
  quietPage,
  api,
}) => {
  api.on('GET /api/organization', () => ({ body: organization }));
  await quietPage.goto('/administration/settings');
  const days = quietPage.getByLabel('Boards in the trash, in days');
  await days.fill('31');

  await quietPage.getByRole('button', { name: 'Save changes' }).click();

  await expect(quietPage.getByText('Enter a whole number from 1 to 30.')).toBeVisible();
  await expect(days).toBeFocused();
  expect(api.requests.some(({ method }) => method === 'PATCH')).toBe(false);
});

test('VWC-02: with a change by somebody else should keep what was entered', async ({
  quietPage,
  api,
}) => {
  api
    .on('GET /api/organization', () => ({ body: organization }))
    .on('PATCH /api/organization', () => problem(412, 'version_mismatch'));
  await quietPage.goto('/administration/settings');
  const name = quietPage.getByLabel('Name of the organisation');
  await name.fill('Hof');

  await quietPage.getByRole('button', { name: 'Save changes' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('Your entries are still here');
  await expect(name).toHaveValue('Hof');
});

test('VWC-02 AK1: with domains that leave accounts outside should tell the number before saving', async ({
  quietPage,
  api,
}) => {
  api
    .on('GET /api/organization', () => ({ body: organization }))
    .on('POST /api/organization/domains-check', () => ({ body: { accounts: 2 } }))
    .on('PATCH /api/organization', ({ body }) => ({ body: { ...organization, ...body } }));
  const isSaved = () => api.requests.some(({ method }) => method === 'PATCH');
  await quietPage.goto('/administration/settings');
  await quietPage.getByLabel('Allowed domains').fill('example.org');
  await quietPage.getByRole('button', { name: 'Save changes' }).click();
  await expect(quietPage.getByRole('alert')).toContainText('2 people with an account have another');
  expect(isSaved()).toBe(false);

  await quietPage.getByRole('button', { name: 'Save anyway' }).click();

  await expect(quietPage.getByText('Settings saved.')).toBeVisible();
  expect(isSaved()).toBe(true);
});

test('VWC-06 AK1: with images filling most of the room should warn next to the limits', async ({
  quietPage,
  api,
}) => {
  api
    .on('GET /api/organization', () => ({ body: organization }))
    .on('GET /api/organization/usage', () => ({
      body: { megabytes: { used: 18_000, limit: 20_480 } },
    }));

  await quietPage.goto('/administration/settings');

  const quotas = quietPage.getByRole('group', { name: 'Quotas' });
  await expect(quotas).toContainText('Images use 18,000 of 20,480 megabytes.');
  await expect(quotas).toContainText('will soon have no room');
});

test('VWC-01 AK2: with entries in the log should show names, old and new value', async ({
  quietPage,
  api,
}) => {
  const event = {
    id: mira.id,
    at: '2026-12-23T10:00:00.000Z',
    actor: { id: mira.id, person: mira },
    action: 'account.role_changed',
    target: { type: 'account', id: aylin.id, person: null },
    before: 'member',
    after: 'admin',
    about: null,
  };
  api.on('GET /api/organization/audit', () => ({ body: { items: [event], next: null } }));

  await quietPage.goto('/administration/audit');

  const entry = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entry).toContainText('Role changed');
  await expect(entry).toContainText('By Mira Sandhoff');
  await expect(entry).toContainText('Account: Former member');
  await expect(entry).toContainText('Member → Admin');
});

test('VWC-01 AK2: with boards and projects changing hands in the log should show what was there before', async ({
  quietPage,
  api,
}) => {
  const [board, team, guest] = [
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c01',
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c02',
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c03',
  ];
  const event = {
    at: '2026-12-23T10:00:00.000Z',
    actor: { id: mira.id, person: mira },
    target: { type: 'board', id: board, person: null },
    ...{ before: null, after: null, about: null },
  };
  const handedOver = {
    ...event,
    ...{ id: board, action: 'board.owner_changed' },
    from: { type: 'account', id: aylin.id, person: aylin },
    to: { type: 'account', id: mira.id, person: mira },
  };
  const deleted = {
    ...event,
    ...{ id: team, action: 'project.access_changed', exactAction: 'project.deleted' },
    from: { type: 'team', id: team, person: null },
  };
  const removed = {
    ...event,
    ...{ id: guest, action: 'board.access_changed', exactAction: 'board.guest_removed' },
    from: { type: 'guest', id: guest, person: null },
  };
  const left = {
    ...event,
    ...{ id: aylin.id, action: 'team.member_changed', exactAction: 'team.rights_removed' },
    target: { type: 'team', id: team, person: null },
    about: { id: aylin.id, person: aylin },
    ended: [{ type: 'board', id: board, right: 'edit' }],
  };
  api.on('GET /api/organization/audit', () => ({
    body: { items: [handedOver, deleted, removed, left], next: null },
  }));

  await quietPage.goto('/administration/audit');

  const entries = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entries.nth(0)).toContainText('Account: Aylin Torun → Account: Mira Sandhoff');
  await expect(entries.nth(1)).toContainText('Project deleted');
  await expect(entries.nth(1)).toContainText(`Team: ${team}`);
  await expect(entries.nth(2)).toContainText('Guest removed from a board');
  await expect(entries.nth(2)).toContainText(`Guest: ${guest}`);
  await expect(entries.nth(3)).toContainText('Access within a team removed');
  await expect(entries.nth(3)).toContainText('Concerns Aylin Torun');
  await expect(entries.nth(3)).toContainText(`Board: ${board}, before: Can edit`);
});

test('VWC-01 AK2: with teams, boards and links in the log should name them, but personal boards of others only by id', async ({
  quietPage,
  api,
}) => {
  const [team, board, link] = [
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c01',
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c02',
    '0b6f3f0e-5a5c-4a63-9a53-2f1f6b1f5c03',
  ];
  const event = (id: string, type: string, name: string | null, isPersonalBoard: boolean) => ({
    id,
    at: '2026-12-23T10:00:00.000Z',
    actor: { id: mira.id, person: mira },
    action: 'board.access_changed',
    target: { type, id, person: null, named: { name, isPersonalBoard } },
    ...{ before: null, after: null, about: null },
  });
  const items = [
    event(team, 'team', 'Tool library', false),
    event(board, 'board', null, true),
    event(link, 'link', 'Repair café', false),
    event(aylin.id, 'link', null, true),
    event(jonas.id, 'board', 'Shelf plan', true),
  ];
  api.on('GET /api/organization/audit', () => ({ body: { items, next: null } }));

  await quietPage.goto('/administration/audit');

  const entries = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entries.nth(0)).toContainText('Team: Tool library');
  await expect(entries.nth(1)).toContainText(`Personal board: ${board}`);
  await expect(entries.nth(2)).toContainText('Link to the board: Repair café');
  await expect(entries.nth(3)).toContainText(`Link to a personal board: ${aylin.id}`);
  await expect(entries.nth(4)).toContainText('Personal board: Shelf plan');
});

test('VWC-01 AK1: with sign-ins in the log should name the account, or say that nobody knows it', async ({
  quietPage,
  api,
}) => {
  const failed = {
    id: mira.id,
    at: '2026-12-23T10:00:00.000Z',
    actor: null,
    action: 'sign_in_failed',
    target: { type: 'account', id: null, person: null },
    before: null,
    after: null,
    about: null,
  };
  const blocked = {
    ...failed,
    id: jonas.id,
    target: { type: 'account', id: aylin.id, person: aylin },
  };
  api.on('GET /api/organization/audit', () => ({ body: { items: [failed, blocked], next: null } }));

  await quietPage.goto('/administration/audit');

  const entries = quietPage.getByRole('list', { name: 'Entries' }).getByRole('listitem');
  await expect(entries.nth(0)).toContainText('Sign-in failed');
  await expect(entries.nth(0)).toContainText('Account: unknown');
  await expect(entries.nth(1)).toContainText('Account: Aylin Torun');
});

test('VWC-02: with an owner should lead from the person menu to the administration', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api);
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();

  await quietPage.getByRole('link', { name: 'Administration' }).click();

  await expect(quietPage.getByRole('heading', { name: 'Accounts' })).toBeVisible();
});

test('VWC-04 AK2: with "Download my data" should save a file', async ({ quietPage, api }) => {
  api.on('GET /api/me/data', () => ({ body: { format: 'zukumi-personal-data' } }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  const download = quietPage.waitForEvent('download');

  await quietPage.getByRole('button', { name: 'Download my data' }).click();

  expect((await download).suggestedFilename()).toBe('zukumi-data.json');
});

test('VWC-02 AK1: with a name of the organisation should show it in the menu and the administration', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api);
  await quietPage.goto('/administration');
  await expect(quietPage.getByRole('main').getByText('Tool library')).toBeVisible();

  await quietPage.getByRole('button', { name: /settings/ }).click();

  await expect(quietPage.getByRole('dialog').getByText('Tool library')).toBeVisible();
});

test('VWC-01 AK4: with a member should lead back to the overview', async ({ quietPage, api }) => {
  api.signedInAs('member');

  await quietPage.goto('/administration');

  await expect(quietPage).toHaveURL('/');
});

for (const [name, path] of [
  ['accounts', '/administration'],
  ['settings', '/administration/settings'],
  ['audit log', '/administration/audit'],
] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`BAR-08 AK1: with the ${name} on a narrow ${colorScheme} page should have no violation`, async ({
      quietPage,
      api,
    }) => {
      answerAccounts(api);
      api
        .on('GET /api/organization', () => ({ body: organization }))
        .on('GET /api/organization/audit', () => ({ body: { items: [], next: null } }));
      await quietPage.emulateMedia({ colorScheme });
      await quietPage.setViewportSize({ width: 390, height: 844 });

      await quietPage.goto(path, { waitUntil: 'networkidle' });

      await expectAccessible(quietPage);
      expect(await overflow(quietPage)).toBe(0);
    });
  }
}
