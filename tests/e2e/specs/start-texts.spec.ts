import { expect, type Page } from '@playwright/test';
import { test } from '../coverage.ts';
import { MockApi } from '../mock-api.ts';

/** Loses the first texts of the page as often as given and counts how often they are asked for. */
async function loseStartTexts(page: Page, times: number): Promise<() => number> {
  let count = 0;
  await page.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    const isStartTable = (await response.text()).includes('Good morning, ');
    if (isStartTable) count += 1;
    await (isStartTable && count <= times ? route.abort() : route.fulfill({ response }));
  });
  return () => count;
}

test('SPR-01: with the first texts lost on the way should start again and show them', async ({
  page,
}) => {
  await new MockApi(page).signedOut().start();
  const asked = await loseStartTexts(page, 1);

  await page.goto('/sign-in');

  await expect(page.getByRole('link', { name: 'Read the privacy notice' })).toBeVisible();
  expect(asked()).toBe(2);
});

test('SPR-01: with the first texts lost for good should not start again and again', async ({
  page,
}) => {
  await new MockApi(page).signedOut().start();
  const asked = await loseStartTexts(page, Number.POSITIVE_INFINITY);

  await page.goto('/sign-in');

  await expect(page.getByRole('heading', { name: 'Who would you like to be?' })).toBeVisible();
  expect(asked()).toBe(2);
});

test('SPR-01: with somebody leaving while the first texts load should not hold them back', async ({
  page,
}) => {
  await new MockApi(page).signedOut().start();
  const [asked, left] = [Promise.withResolvers<null>(), Promise.withResolvers<null>()];
  let count = 0;
  await page.route('**/_nuxt/*.js', async (route) => {
    const response = await route.fetch();
    if (!(await response.text()).includes('Good morning, ')) return route.fulfill({ response });
    count += 1;
    asked.resolve(null);
    await left.promise;
    return route.abort();
  });

  await page.goto('/sign-in', { waitUntil: 'commit' });
  await asked.promise;
  await page.evaluate(() => dispatchEvent(new Event('beforeunload')));
  left.resolve(null);

  await expect(page.getByRole('heading', { name: 'Who would you like to be?' })).toBeVisible();
  expect(count).toBe(1);
});
