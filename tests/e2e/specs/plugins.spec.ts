import { expect } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { problem } from '../mock-api.ts';
import { organization } from '../support/administration.ts';

test('with a plugin switched on should save it at once and keep it on', async ({
  quietPage,
  api,
}) => {
  const isOn = { ...organization, version: 4, plugins: { markdown: true, code: false } };
  api
    .on('GET /api/organization', () => ({ body: organization }))
    .on('PATCH /api/organization', () => ({ body: isOn }));
  await quietPage.goto('/administration/plugins');
  const markdown = quietPage.getByRole('switch', { name: 'Markdown' });
  await expect(markdown).not.toBeChecked();

  await markdown.click();

  await expect(markdown).toBeChecked();
  expect(api.requests.find(({ method }) => method === 'PATCH')?.body).toEqual({
    plugins: { markdown: true },
  });
});

test('with a refusal should say so and leave the plugin off', async ({ quietPage, api }) => {
  api
    .on('GET /api/organization', () => ({ body: organization }))
    .on('PATCH /api/organization', () => problem(403, 'forbidden'));
  await quietPage.goto('/administration/plugins');
  const markdown = quietPage.getByRole('switch', { name: 'Markdown' });

  await markdown.click();

  await expect(quietPage.getByRole('alert')).toBeVisible();
  await expect(markdown).not.toBeChecked();
});

test('on a phone should fit the page and be accessible', async ({ quietPage, api }) => {
  api.on('GET /api/organization', () => ({ body: organization }));
  await quietPage.setViewportSize({ width: 390, height: 844 });
  await quietPage.goto('/administration/plugins');

  await expect(quietPage.getByRole('switch', { name: 'Markdown' })).toBeVisible();

  expect(await overflow(quietPage)).toBe(0);
  await expectAccessible(quietPage);
});
