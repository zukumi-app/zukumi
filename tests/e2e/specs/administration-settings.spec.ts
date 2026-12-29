import { expect } from '@playwright/test';
import { test } from '../fixtures.ts';
import { problem } from '../mock-api.ts';
import { organization } from '../support/administration.ts';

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
  await expect(quietPage.getByRole('alert')).toContainText(
    '2 people with an account have an e-mail address with another domain',
  );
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
