import { expect, type Page } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { board, detailsOf, persons, problem } from '../mock-api.ts';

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

test('ZUG-01: with a server that takes long should say from the start that the page is loading', async ({
  quietPage,
  api,
}) => {
  api.signedOut().on('GET /auth/demo', () => ({ body: { persons: [] } }));
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/auth/demo', async (route) => {
    await isWanted;
    await route.fallback();
  });
  await quietPage.goto('/sign-in');

  await expect(quietPage.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  const hint = quietPage.getByText('Loading', { exact: true });
  await expect(hint).toBeVisible();
  await expectAccessible(quietPage);

  letCome(undefined);
  await expect(quietPage.getByRole('button', { name: 'Continue to sign in' })).toBeVisible();
  await expect(hint).toHaveCount(0);
});

/** What a provider answers in place of the real one. */
const pageOfProvider = (title: string) => ({
  contentType: 'text/html',
  body: `<!doctype html><title>${title}</title>`,
});

test.describe('with a provider', () => {
  test.beforeEach(({ api }) => {
    api.signedOut().on('GET /auth/demo', () => ({ body: { persons: [] } }));
  });

  test('ZUG-01 AK1: with a board address opened should go to the provider and name the board', async ({
    quietPage,
  }) => {
    await quietPage.route('**/auth/oidc/start*', (route) =>
      route.fulfill(pageOfProvider('Provider')),
    );
    await quietPage.goto('/boards/00000000-0000-4000-8000-000000000107');
    await expect(quietPage.getByRole('heading', { name: 'Sign in' })).toBeVisible();

    await quietPage.getByRole('button', { name: 'Continue to sign in' }).click();

    await expect(quietPage).toHaveTitle('Provider');
    const { searchParams } = new URL(quietPage.url());
    expect(searchParams.get('returnTo')).toBe('/boards/00000000-0000-4000-8000-000000000107');
  });

  test('ZUG-01 AK2, AK6: with a refused sign-in should say what to do and show the privacy hint', async ({
    quietPage,
  }) => {
    await quietPage.goto('/sign-in?problem=not_admitted');

    await expect(quietPage.getByRole('alert')).toContainText(
      'Ask your organisation’s administration',
    );
    await expect(quietPage.getByRole('button', { name: 'Continue to sign in' })).toBeEnabled();
    await expect(quietPage.getByText('Zukumi stores your name')).toBeVisible();
    await expect(quietPage.getByRole('list', { name: 'Fictional people' })).toHaveCount(0);
    await expectAccessible(quietPage);
  });

  test('ZUG-03 AK1: with signing out at the provider as well should end the own session first', async ({
    quietPage,
    api,
  }) => {
    api.on('POST /auth/logout', () => ({ status: 204 }));
    await quietPage.route('**/auth/oidc/leave', (route) =>
      route.fulfill(pageOfProvider('Signed out there')),
    );
    await quietPage.goto('/sign-in');

    await quietPage.getByRole('button', { name: 'Sign out of your organisation' }).click();

    await expect(quietPage).toHaveTitle('Signed out there');
    expect(api.requests.some(({ path }) => path === '/auth/logout')).toBe(true);
  });

  test('ZUG-01: with a made-up reason in the address should show no message', async ({
    quietPage,
  }) => {
    await quietPage.goto('/sign-in?problem=pay_now');

    await expect(quietPage.getByRole('button', { name: 'Continue to sign in' })).toBeVisible();
    await expect(quietPage.getByRole('alert')).toHaveCount(0);
  });
});

const waiting = 'zukumi';

/** Leaves a change in the browser that no server has, as a tab without a connection does. */
async function leaveChange(page: Page, owner: string): Promise<void> {
  await page.evaluate(
    async ([name, person]) => {
      const { promise, resolve, reject } = Promise.withResolvers<undefined>();
      const opening = indexedDB.open(name, 1);
      opening.onupgradeneeded = () => {
        opening.result.createObjectStore('queue');
        opening.result.createObjectStore('texts');
      };
      opening.onsuccess = () => {
        const change = opening.result.transaction('queue', 'readwrite');
        change.objectStore('queue').put({}, [person, 'board', 'tab', 0]);
        change.oncomplete = () => {
          opening.result.close();
          resolve(undefined);
        };
      };
      opening.onerror = () => {
        reject(opening.error ?? new Error('The database did not open'));
      };
      await promise;
    },
    [waiting, owner] as const,
  );
}

/** How many changes this browser still has for the server. */
const countWaiting = (page: Page): Promise<number> =>
  page.evaluate((name) => {
    const { promise, resolve } = Promise.withResolvers<number>();
    const opening = indexedDB.open(name);
    opening.onsuccess = () => {
      const counting = opening.result.transaction('queue').objectStore('queue').count();
      counting.onsuccess = () => {
        opening.result.close();
        resolve(counting.result);
      };
    };
    return promise;
  }, waiting);

test.describe('with a provider and somebody still signed in', () => {
  test.beforeEach(async ({ quietPage, api }) => {
    api.on('GET /auth/demo', () => ({ body: { persons: [] } }));
    api.on('POST /auth/logout', () => ({ status: 204 }));
    await quietPage.route('**/auth/oidc/leave', (route) => {
      const isEnded = api.requests.some(({ path }) => path === '/auth/logout');
      return route.fulfill(pageOfProvider(isEnded ? 'Signed out there' : 'Still signed in here'));
    });
    await quietPage.goto('/sign-in');
    await leaveChange(quietPage, persons.mira.id);
    await quietPage.getByRole('button', { name: 'Sign out of your organisation' }).click();
    await expect(quietPage.getByRole('alert')).toContainText('1 change is not saved yet.');
  });

  test('ZUG-03 AK1: with unsaved changes should ask first and keep them for whoever stays', async ({
    quietPage,
    api,
  }) => {
    await expectAccessible(quietPage);

    await quietPage.getByRole('button', { name: 'Stay signed in' }).click();

    await expect(quietPage.getByRole('alert')).toHaveCount(0);
    expect(api.requests.some(({ path }) => path === '/auth/logout')).toBe(false);
    expect(await countWaiting(quietPage)).toBe(1);
  });

  test('BAR-04 AK3: with the question about unsaved changes should lead the keyboard to it and back', async ({
    quietPage,
  }) => {
    const stay = quietPage.getByRole('button', { name: 'Stay signed in' });
    await expect(stay).toBeFocused();

    await quietPage.keyboard.press('Enter');

    const leave = quietPage.getByRole('button', { name: 'Sign out of your organisation' });
    await expect(leave).toBeFocused();
  });

  test('ZUG-03 AK1: with unsaved changes discarded should remove them and go on to the provider', async ({
    quietPage,
    api,
  }) => {
    await quietPage.getByRole('button', { name: 'Discard and sign out' }).click();

    await expect(quietPage).toHaveTitle('Signed out there');
    expect(api.requests.some(({ path }) => path === '/auth/logout')).toBe(true);
    expect(await countWaiting(quietPage)).toBe(0);
  });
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

for (const locale of ['en-GB', 'de-AT', 'fr-FR']) {
  test.describe(`browser language ${locale}`, () => {
    test.use({ locale });

    test(`SPR-02 AK1: with ${locale} preferred by the browser should start in English`, async ({
      quietPage,
      api,
    }) => {
      api.signedOut();

      await quietPage.goto('/');

      await expect(quietPage.getByRole('heading', { name: english })).toBeVisible();
      await expect(quietPage.locator('html')).toHaveAttribute('lang', 'en');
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

  await expect(quietPage.getByRole('alert')).toContainText('Try again in a minute');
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

test('SPR-02 AK2: with a language chosen on the sign-in page should keep it for the next visit', async ({
  quietPage,
  api,
}) => {
  api.signedOut();
  await quietPage.goto('/');

  await quietPage.getByRole('combobox', { name: 'Language' }).click();
  await quietPage.getByRole('option', { name: 'Deutsch' }).click();
  await expect(quietPage.locator('html')).toHaveAttribute('lang', 'de');
  await quietPage.reload();

  await expect(quietPage.locator('html')).toHaveAttribute('lang', 'de');
});

test('SPR-01: with a translated language chosen should say that no native speaker has read it', async ({
  quietPage,
  api,
}) => {
  api.signedOut();
  await quietPage.goto('/');

  await selectOption(quietPage, 'Language', 'العربية');

  await expect(quietPage.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(quietPage.getByRole('combobox', { name: 'اللغة' })).toHaveAccessibleDescription(
    'لم يقرأ هذه الترجمة بعد أي شخص لغته الأم هي العربية.',
  );
  expect(await overflow(quietPage)).toBe(0);
});

test.describe('browser language de-DE', () => {
  test.use({ locale: 'de-DE' });

  test('SPR-02 AK1: with nothing chosen should start in English all the same', async ({
    quietPage,
    api,
    context,
  }) => {
    api.signedOut();

    await quietPage.goto('/');

    await expect(quietPage.getByRole('button', { name: 'Mira Sandhoff' })).toBeVisible();
    await expect(quietPage.locator('html')).toHaveAttribute('lang', 'en');
    // The server would take it for the choice of somebody who has been here before.
    expect(await context.cookies()).toEqual([]);
  });

  test('SPR-07 AK3: with German active should show the privacy notice in German', async ({
    quietPage,
    api,
    context,
    baseURL,
  }) => {
    api.signedOut();
    await context.addCookies([{ name: 'zukumi-language', value: 'de', url: baseURL ?? '' }]);

    await quietPage.goto('/privacy');

    await expect(quietPage.getByRole('heading', { name: 'Datenschutzhinweis' })).toBeVisible();
    await expect(quietPage.getByText('Was Zukumi nicht speichert')).toBeVisible();
  });
});
