import { expect } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { board, detailsOf, problem } from '../mock-api.ts';

const english = 'Who would you like to be?';
const german = 'Als wen möchten Sie sich anmelden?';

test('ZUG-02 AK1: with one click on a person should be signed in', async ({ quietPage, api }) => {
  api.signedOut().boards(board(1));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Aylin Torun' }).click();

  await expect(quietPage.getByRole('link', { name: 'Board 1' })).toBeVisible();
  expect(api.requests.find(({ method }) => method === 'POST')?.body['person']).toBe('aylin');
});

test('ZUG-02 AK1: with a server that takes long should show who is being signed in', async ({
  quietPage,
  api,
}) => {
  api.signedOut().boards(board(1));
  await quietPage.goto('/');
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/auth/demo', async (route) => {
    if (route.request().method() === 'POST') await isWanted;
    await route.fallback();
  });
  const aylin = quietPage.getByRole('button', { name: 'Aylin Torun' });

  await aylin.click();

  await expect(aylin).toContainText('Signing you in …');
  await expect(quietPage.getByRole('button', { name: 'Jonas Perlich' })).toBeDisabled();
  await expect(quietPage.getByRole('button', { name: 'Jonas Perlich' })).not.toContainText(
    'Signing',
  );
  letCome(undefined);
  await expect(quietPage.getByRole('link', { name: 'Board 1' })).toBeVisible();
});

test('ZUG-02 AK5: with a board address opened while signed out should lead back to it', async ({
  quietPage,
  api,
}) => {
  const opened = board(7);
  api.signedOut().on('GET /api/boards/*', () => ({ body: detailsOf(opened) }));
  await quietPage.goto(`/boards/${String(opened['id'])}`);

  await quietPage.getByRole('button', { name: 'Mira Sandhoff' }).click();

  await expect(quietPage).toHaveURL(`/boards/${String(opened['id'])}`);
});

test('ZUG-02 AK7: with the sign-in page should show the privacy hint and lead to the full text', async ({
  quietPage,
  api,
}) => {
  api.signedOut();
  await quietPage.goto('/');
  await expect(quietPage.getByText('Zukumi stores your name')).toBeVisible();

  await quietPage.getByRole('link', { name: 'Read the privacy notice' }).click();

  await expect(quietPage.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('BAR-07 AK1, ZUG-02 AK7: with the privacy hint should have a large link that leaves the lines evenly spaced', async ({
    quietPage,
    api,
  }) => {
    api.signedOut();
    await quietPage.goto('/');
    const link = quietPage.getByRole('link', { name: 'Read the privacy notice' });
    await expect(link).toBeVisible();

    const { target, lines } = await link.evaluate((element) => {
      const hint = element.parentElement ?? element;
      const line = Number.parseFloat(getComputedStyle(hint).lineHeight);
      return {
        target: element.getBoundingClientRect().height,
        lines: hint.getBoundingClientRect().height / line,
      };
    });

    expect(target).toBeGreaterThanOrEqual(44);
    expect(lines).toBeCloseTo(Math.round(lines), 1);
  });
});

for (const [locale, title, language] of [
  ['en-GB', english, 'en'],
  ['de-AT', german, 'de'],
  ['fr-FR', english, 'en'],
] as const) {
  test.describe(`browser language ${locale}`, () => {
    test.use({ locale });

    test(`SPR-02 AK1: with ${locale} preferred should show an offered language`, async ({
      quietPage,
      api,
    }) => {
      api.signedOut();

      await quietPage.goto('/');

      await expect(quietPage.getByRole('heading', { name: title })).toBeVisible();
      await expect(quietPage.locator('html')).toHaveAttribute('lang', language);
    });
  });
}

test('SPR-02 AK2: with a language chosen before signing in should keep it at the account', async ({
  quietPage,
  api,
}) => {
  api.signedOut().boards(board(1));
  await quietPage.goto('/');
  await selectOption(quietPage, 'Language', 'Deutsch');

  await quietPage.getByRole('button', { name: 'Mira Sandhoff' }).click();

  await expect(quietPage.getByRole('button', { name: 'Neues Board' })).toBeVisible();
  expect(api.requests.find(({ method }) => method === 'PATCH')?.body).toEqual({ language: 'de' });
});

test('SPR-02 AK5: with English active should load no other table', async ({ quietPage, api }) => {
  api.signedOut();
  const scripts: Promise<string>[] = [];
  quietPage.on('response', (response) => {
    if (response.request().resourceType() === 'script') scripts.push(response.text());
  });

  await quietPage.goto('/', { waitUntil: 'networkidle' });

  const loaded = (await Promise.all(scripts)).join('\n');
  expect(loaded).toContain(english);
  expect(loaded).not.toContain(german);
});

test('with too many attempts should say what helps', async ({ quietPage, api }) => {
  api.signedOut().on('POST /auth/demo', () => problem(429, 'rate_limited'));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Mira Sandhoff' }).click();

  await expect(quietPage.getByRole('alert')).toContainText('Wait a minute');
});

test('with the page should use the delivered typeface', async ({ quietPage, api }) => {
  api.signedOut();
  await quietPage.goto('/');
  await expect(quietPage.getByRole('heading', { name: english })).toBeVisible();

  const loaded = await quietPage.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter(({ status }) => status === 'loaded')
      .map(({ family }) => family);
  });

  expect(loaded).toContain('Figtree');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with sign-in in the ${colorScheme} scheme should have no violation`, async ({
    quietPage,
    api,
  }) => {
    api.signedOut();
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.goto('/');
    await expect(quietPage.getByRole('button', { name: 'Mira Sandhoff' })).toBeVisible();

    await expectAccessible(quietPage);
  });
}

test('SPR-06 AK1: with texts 40 % longer on a phone should not overflow', async ({
  quietPage,
  api,
  context,
  baseURL,
}) => {
  api.signedOut();
  await context.addCookies([{ name: 'zukumi-language', value: 'qps', url: baseURL ?? '' }]);
  await quietPage.setViewportSize({ width: 390, height: 844 });

  await quietPage.goto('/');

  await expect(quietPage.getByRole('heading', { name: '~' })).toBeVisible();
  expect(await overflow(quietPage)).toBe(0);
});

test.describe('browser language de-DE', () => {
  test.use({ locale: 'de-DE' });

  test('SPR-07 AK3: with German active should show the privacy notice in German', async ({
    quietPage,
    api,
  }) => {
    api.signedOut();

    await quietPage.goto('/privacy');

    await expect(quietPage.getByRole('heading', { name: 'Datenschutzhinweis' })).toBeVisible();
    await expect(quietPage.getByText('Was Zukumi nicht speichert')).toBeVisible();
  });
});
