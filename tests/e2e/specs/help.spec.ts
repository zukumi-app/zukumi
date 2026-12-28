import { expect } from '@playwright/test';
import { tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, test } from '../fixtures.ts';

const number = '3f0c1d9e-7a44-4a0b-9d0e-5b6f1c2a7e88';

test('PER-08 AK2: with a problem to report should send exactly what the page shows', async ({
  quietPage,
  api,
}) => {
  api.on('POST /api/problems', () => ({ status: 204 }));
  await quietPage.goto('/help');
  await quietPage.getByLabel('Number from the error message').fill(number);
  const shown = await quietPage.locator('form').getByRole('definition').allTextContents();

  await quietPage.getByRole('button', { name: 'Send report' }).click();

  await expect(quietPage.getByText('The report has been sent.')).toBeVisible();
  const [browser, version] = shown;
  expect(api.requests.find(({ path }) => path === '/api/problems')?.body).toEqual({
    requestId: number,
    browser,
    version,
  });
});

test('PER-08 AK2: with other text as the number should not send it', async ({ quietPage, api }) => {
  await quietPage.goto('/help');
  await quietPage.getByLabel('Number from the error message').fill('my note about the budget');

  await quietPage.getByRole('button', { name: 'Send report' }).click();

  await expect(quietPage.getByText('This number is not complete.')).toBeVisible();
  expect(api.requests.filter(({ path }) => path === '/api/problems')).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`PER-08 AK1, BAR-08 AK1: with a phone in ${colorScheme} should show the guides without violation`, async ({
    quietPage,
    api,
  }) => {
    api.signedOut();
    await quietPage.setViewportSize({ width: 390, height: 844 });
    await quietPage.emulateMedia({ colorScheme });

    await quietPage.goto('/help');

    await expect(quietPage.getByRole('heading', { name: 'Write notes' })).toBeVisible();
    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
    expect(await tooSmall(quietPage, 24)).toEqual([]);
  });
}

test('PER-08 AK1: with the person menu open should lead to the help next to the board', async ({
  quietPage,
  api,
}) => {
  api.boards();
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: /settings/ }).click();

  const link = quietPage.getByRole('link', { name: 'Help' });
  await expect(link).toHaveAttribute('href', '/help');
  await expect(link).toHaveAttribute('target', '_blank');
});

test('PER-08 AK1: with the help open should explain rounds and list the shortcuts without the internet', async ({
  quietPage,
  api,
}) => {
  api.signedOut();
  const origins = new Set<string>();
  quietPage.on('request', (request) => {
    const { origin, protocol } = new URL(request.url());
    if (protocol.startsWith('http')) origins.add(origin);
  });

  await quietPage.goto('/help');

  for (const name of ['Write in private with Incognito', 'Write without names', 'Shortcuts']) {
    await expect(quietPage.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  expect([...origins]).toEqual([new URL(quietPage.url()).origin]);
});

test('with the licences wanted should show those of all packages, fonts and icons in the app', async ({
  quietPage,
  request,
}) => {
  await quietPage.goto('/help');

  const link = quietPage.getByRole('link', { name: 'Licences of the fonts, icons and packages' });

  await expect(link).toHaveAttribute('target', '_blank');
  const answer = await request.get((await link.getAttribute('href')) ?? '');
  expect(answer.headers()['content-type']).toBe('text/plain; charset=utf-8');
  const text = await answer.text();
  for (const part of [
    'SIL OPEN FONT LICENSE',
    'Lucide Icons',
    '\nvue 3.',
    '\nreka-ui ',
    '\nyjs ',
  ]) {
    expect(text).toContain(part);
  }
  expect(text).toContain('The above copyright notice and this permission notice shall be included');
});

test('with nobody signed in should show the guides without the report', async ({
  quietPage,
  api,
}) => {
  api.signedOut();

  await quietPage.goto('/help');

  await expect(quietPage.getByRole('heading', { name: 'Write notes' })).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Send report' })).toHaveCount(0);
  await expect(quietPage.getByRole('link', { name: 'To the overview' })).toHaveCount(0);
});
