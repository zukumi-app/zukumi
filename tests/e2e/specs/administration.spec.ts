import { expect } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { problem } from '../mock-api.ts';
import {
  mira,
  jonas,
  organization,
  answerAccounts,
  openAccount,
} from '../support/administration.ts';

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

test('VWC-03 AK3: with the role changed while the data is on its way should save it at once', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api);
  api.on('PATCH /api/organization/accounts/*', () => ({ status: 204 }));
  const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
  await quietPage.route('**/accounts/*/data', async (route) => {
    await isAllowed;
    await route.fulfill({ json: {} });
  });
  await openAccount(quietPage, 'Aylin Torun');
  const download = quietPage.getByRole('button', { name: 'Download data' });
  await download.click();
  await expect(download).toBeDisabled();

  await selectOption(quietPage, 'Role', 'Admin');

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'PATCH')?.body)
    .toEqual({ role: 'admin' });
  await expect(quietPage.getByRole('combobox', { name: 'Role' })).toHaveText('Admin');
  await expect(download).toBeDisabled();
  allow(undefined);
  await expect(download).toBeEnabled();
});

test('VWC-03 AK3: with a role refused after the account has been closed should still say so', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api);
  api.on('PATCH /api/organization/accounts/*', () => problem(409, 'last_owner'));
  const { promise: isAllowed, resolve: allow } = Promise.withResolvers<undefined>();
  await quietPage.route('**/organization/accounts/*', async (route) => {
    if (route.request().method() === 'PATCH') await isAllowed;
    await route.fallback();
  });
  await openAccount(quietPage, 'Aylin Torun');
  await selectOption(quietPage, 'Role', 'Admin');
  await quietPage.keyboard.press('Escape');
  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  await expect(quietPage.getByText('Saving …')).toBeVisible();

  allow(undefined);

  await expect(quietPage.getByText('at least one owner')).toBeVisible();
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
