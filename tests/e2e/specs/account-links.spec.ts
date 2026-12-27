import { expect, type Page } from '@playwright/test';
import { test } from '../fixtures.ts';
import { persons, problem, type MockApi } from '../mock-api.ts';

const { aylin } = persons;
const alsoRevoke = /Also revoke 2 links/;

/** The server revokes nothing as long as the account is not blocked. */
async function openAccount(page: Page, api: MockApi): Promise<void> {
  let state = 'active';
  let links = 2;
  api
    .on('GET /api/organization/accounts', () => ({
      body: {
        items: [
          {
            person: aylin,
            email: 'aylin@example.org',
            role: 'member',
            state,
            deletionAt: null,
          },
        ],
        next: null,
      },
    }))
    .on('GET /api/organization/accounts/*/belongings', () => ({
      body: {
        teams: [],
        personalBoards: 0,
        sharedBoards: [],
        boardsUsedByOthers: 0,
        linksOnOtherBoards: links,
      },
    }))
    .on('PUT /api/organization/accounts/*/block', () => {
      state = 'blocked';
      return { status: 204 };
    })
    .on('DELETE /api/organization/accounts/*/links', () => {
      if (state !== 'blocked') return problem(400, 'invalid_request');
      links = 0;
      return { status: 204 };
    });
  await page.goto('/administration');
  await page.getByRole('button', { name: 'Aylin Torun' }).click();
}

const revocations = (api: MockApi) => api.requests.filter(({ path }) => path.endsWith('/links'));

test('VWC-03: with links on boards of others should keep them unless chosen', async ({
  quietPage,
  api,
}) => {
  await openAccount(quietPage, api);
  await expect(quietPage.getByRole('switch', { name: alsoRevoke })).not.toBeChecked();

  await quietPage.getByRole('button', { name: 'Block account' }).click();

  await expect(quietPage.getByRole('button', { name: 'Unblock account' })).toBeVisible();
  await expect(quietPage.getByText('2 links created by this person')).toBeVisible();
  expect(revocations(api)).toEqual([]);
});

test('VWC-03: with the links chosen should revoke them after blocking', async ({
  quietPage,
  api,
}) => {
  await openAccount(quietPage, api);
  await quietPage.getByRole('switch', { name: alsoRevoke }).click();

  await quietPage.getByRole('button', { name: 'Block account' }).click();

  await expect.poll(() => revocations(api).length).toBe(1);
  await expect(quietPage.getByText('2 links created by this person')).toHaveCount(0);
  await expect(quietPage.getByRole('alert')).toHaveCount(0);
});

test('VWC-03: with links that could not be revoked should offer it again', async ({
  quietPage,
  api,
}) => {
  await openAccount(quietPage, api);
  api.on('DELETE /api/organization/accounts/*/links', () => problem(503, 'unavailable'));
  await quietPage.getByRole('switch', { name: alsoRevoke }).click();

  await quietPage.getByRole('button', { name: 'Block account' }).click();

  await expect(quietPage.getByRole('alert')).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Revoke links' })).toBeVisible();
});
