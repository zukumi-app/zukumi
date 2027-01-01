import { expect } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { board } from '../mock-api.ts';
import { openMySpace, dialogOf, extras, measure } from '../support/my-space.ts';

test('BAR-09 AK1, AK2: with the extras for accessibility switched on should change the page at once, and back', async ({
  quietPage,
  api,
}) => {
  // Without boards, the header leads to the search.
  api.boards();
  await quietPage.goto('/');
  await expect(quietPage.getByRole('link', { name: 'Search' })).toBeVisible();
  const before = await measure(quietPage);
  await openMySpace(quietPage);
  for (const name of extras) {
    await expect(quietPage.getByRole('switch', { name })).not.toBeChecked();
    await quietPage.getByRole('switch', { name }).click();
  }

  // The page changes together with its next picture.
  await expect(quietPage.locator('html')).toHaveClass(/larger-targets/);
  const after = await measure(quietPage);
  await quietPage.getByRole('button', { name: 'Reset “Accessibility”' }).click();

  expect(after.text).toBeGreaterThan(before.text);
  expect(after.target).toBeGreaterThanOrEqual(44);
  expect(before.target).toBeLessThan(44);
  expect(after.soft).not.toBe(before.soft);
  await expect.poll(() => measure(quietPage)).toEqual(before);
});

test('BAR-09 AK2: with somebody signed out should show the page as usual to the next person', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1)).prefers({ largerText: true });
  await quietPage.goto('/');
  await expect(quietPage.locator('html')).toHaveClass(/larger-text/);

  await quietPage.getByRole('button', { name: /settings/ }).click();
  await quietPage.getByRole('button', { name: 'Sign out', exact: true }).click();

  await expect(quietPage).toHaveURL(/sign-in/);
  await expect(quietPage.locator('html')).not.toHaveClass(/larger-text/);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-09 AK1: with every extra on a narrow ${colorScheme} page should fit and have no violation`, async ({
    quietPage,
    api,
  }) => {
    api.boards(board(1), board(2));
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.setViewportSize({ width: 320, height: 640 });
    await quietPage.goto('/');
    await openMySpace(quietPage);
    for (const name of extras) await quietPage.getByRole('switch', { name }).click();

    await expectAccessible(quietPage);
    const inDialog = await overflow(quietPage);
    await quietPage.getByRole('button', { name: 'Close' }).click();
    await expect(dialogOf(quietPage)).toHaveCount(0);

    await expectAccessible(quietPage);
    expect([inDialog, await overflow(quietPage)]).toEqual([0, 0]);
  });
}

test('BAR-09 AK4: with a new person should show one hint that leads to the settings, and never again', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1)).prefers({ settingsHintShown: false });
  await quietPage.goto('/');
  const hint = quietPage.getByText('You can make texts and buttons larger');
  await expect(hint).toBeVisible();
  await expectAccessible(quietPage);

  await quietPage.getByRole('button', { name: 'Accessibility' }).click();

  await expect(dialogOf(quietPage).getByRole('switch', { name: 'Larger text' })).toBeVisible();
  await expect(hint).toHaveCount(0);
  const saved = api.requests.filter(({ method }) => method === 'PATCH').map(({ body }) => body);
  expect(saved).toEqual([{ settingsHintShown: true }]);
  await quietPage.reload();
  await expect(quietPage.getByRole('article').first()).toBeVisible();
  await expect(hint).toHaveCount(0);
});

test('BAR-09 AK4: with the hint in German should lead to the same settings', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1)).prefers({ language: 'de', settingsHintShown: false });
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Barrierefreiheit' }).click();

  await expect(quietPage.getByRole('switch', { name: 'Größere Schrift' })).toBeVisible();
});
