import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { persons, type MockApi } from '../mock-api.ts';

export const { mira, jonas, aylin } = persons;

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

export const organization = {
  name: 'Werkhof',
  defaultLanguage: 'en',
  allowedDomains: [],
  allowsGuests: true,
  longestLinkDays: 90,
  highestLinkRight: 'edit',
  allowsHidingPointer: true,
  plugins: { markdown: false, code: false },
  retention: { trashDays: 30, deletedObjectDays: 30, automaticVersionDays: 30 },
  quotas: { boardObjects: 20_000, boardMegabytes: 500, organizationMegabytes: 20_480 },
  version: 3,
  longerLinks: 0,
};

export function answerAccounts(api: MockApi, more = {}, linksOnOtherBoards = 0): void {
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

export async function openAccount(page: Page, name: string): Promise<void> {
  await page.goto('/administration');
  await page.getByRole('button', { name }).click();
}

test('VWC-04 AK3: with a deletion should first say what goes, what stays and until when', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api);
  await openAccount(quietPage, 'Aylin Torun');

  await quietPage.getByRole('button', { name: 'Delete account' }).click();

  const group = quietPage.getByRole('group', { name: /cancel the deletion until/ });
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

  await expect(quietPage.getByRole('button', { name: 'Cancel deletion' })).toBeVisible();
  await expect(quietPage.getByRole('heading', { name: 'Delete account' })).toBeFocused();
});

test('VWC-04 AK3: with a deletion taken back should leave the account blocked', async ({
  quietPage,
  api,
}) => {
  answerAccounts(api, { state: 'deleting', deletionAt });
  api.on('DELETE /api/organization/accounts/*/deletion', () => ({ status: 204 }));
  await openAccount(quietPage, 'Aylin Torun');
  const dialog = quietPage.getByRole('dialog', { name: 'Aylin Torun' });
  await expect(dialog.getByRole('status').first()).toContainText('2026');

  await dialog.getByRole('button', { name: 'Cancel deletion' }).click();

  await expect(dialog.getByRole('status').first()).toHaveText('Blocked');
  await expect(dialog.getByRole('button', { name: 'Unblock account' })).toBeVisible();
});
