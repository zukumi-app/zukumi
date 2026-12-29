import { expect, type Page } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { speak } from '../language.ts';
import { board, detailsOf, personalPlace, persons, problem } from '../mock-api.ts';

const longName = 'A very long board name that somebody wrote to test this page';

test('BRD-01 AK1: with visited boards should lead back to the last one with one click', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1, { name: 'Tool wall' }), board(2));
  await quietPage.goto('/');
  const latest = quietPage.getByRole('region', { name: 'Continue' });

  await latest.getByRole('link', { name: 'Tool wall' }).click();

  await expect(quietPage).toHaveURL(/\/boards\/.+101$/);
});

test('BRD-01 AK2: with people at work should show content, place and names', async ({
  quietPage,
  api,
}) => {
  api.boards(
    board(1, { place: personalPlace(persons.jonas), present: [persons.jonas, persons.aylin] }),
  );

  await quietPage.goto('/');

  const card = quietPage.getByRole('article');
  await expect(card).toContainText('Shared by Jonas Perlich');
  await expect(card).toContainText('Jonas Perlich and Aylin Torun here now');
  await expect(card.locator('svg[viewBox*="-40"] rect').first()).toBeVisible();
});

test('BRD-01 AK1: with a new board nobody has touched should lead back to the one before', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1, { name: 'Just opened', isUntouched: true }), board(2, { name: 'Tool wall' }));

  await quietPage.goto('/');

  const latest = quietPage.getByRole('region', { name: 'Continue' });
  await expect(latest.getByRole('link')).toHaveText('Tool wall');
  await expect(quietPage.getByRole('link', { name: 'Just opened' })).toBeVisible();
});

test('BRD-01 AK2: with own boards should tell how many others can open them', async ({
  quietPage,
  api,
}) => {
  api.boards(
    board(1, { sharedWith: 4 }),
    board(2, { sharedWith: 1 }),
    board(3, { sharedWith: 0 }),
    board(4, { place: personalPlace(persons.jonas), sharedWith: 4 }),
  );

  await quietPage.goto('/');

  const cardOf = (name: string) => quietPage.getByRole('article').filter({ hasText: name });
  await expect(cardOf('Board 1').getByText(/^Personal/)).toHaveText('Personal, shared with 4');
  await expect(cardOf('Board 2').getByText(/^Personal/)).toHaveText('Personal, shared with 1');
  await expect(cardOf('Board 3').getByText(/^Personal/)).toHaveText('Personal');
  await expect(cardOf('Board 4')).toContainText('Shared by Jonas Perlich');
  await expect(cardOf('Board 4')).not.toContainText('shared with');
});

test('BRD-01 AK3: with thirteen boards should add the recently opened ones', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 13 }, (_, index) => board(index)));

  await quietPage.goto('/');

  const recent = quietPage.getByRole('region', { name: 'Recently opened' });
  await expect(recent.getByRole('listitem')).toHaveCount(4);
  await expect(
    quietPage.getByRole('region', { name: 'All boards' }).getByRole('listitem'),
  ).toHaveCount(13);
});

test('BRD-01 AK5: with 1,500 boards should load a page of them and only the pictures in view', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 1_500 }, (_, index) => board(index, { name: longName })));

  await quietPage.goto('/', { waitUntil: 'networkidle' });

  const all = quietPage.getByRole('region', { name: 'All boards' });
  await expect(all.locator('li')).toHaveCount(100);
  await expect(all.getByRole('status')).toHaveText('More than 100 boards');
  expect(api.requests.filter(({ path }) => path === '/api/boards')).toHaveLength(3);
  const pictures = api.requests.filter(({ path }) => path.endsWith('/preview'));
  expect(pictures.length).toBeLessThan(40);
  expect(await overflow(quietPage)).toBe(0);
});

test('BRD-10 AK4: with more boards asked for should add them and focus the first new one', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 120 }, (_, index) => board(index + 1)));
  await quietPage.goto('/');
  const all = quietPage.getByRole('region', { name: 'All boards' });

  await all.getByRole('button', { name: 'Show more boards' }).click();

  await expect(all.getByRole('link', { name: 'Board 101', exact: true })).toBeFocused();
  await expect(all.locator('li')).toHaveCount(120);
  await expect(all.getByRole('status')).toHaveText('120 boards');
  await expect(all.getByRole('button', { name: 'Show more boards' })).toHaveCount(0);
});

test('BRD-10 AK3: with only favourites chosen should still show them after a visit to a board', async ({
  quietPage,
  api,
}) => {
  api
    .boards(...Array.from({ length: 13 }, (_, index) => board(index, { isFavorite: index > 7 })))
    .on('GET /api/boards/*', () => problem(404, 'not_found'));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'All favourites' }).click();
  const favorites = quietPage.getByRole('region', { name: 'Favourites' });
  await expect(favorites.locator('li')).toHaveCount(5);
  await expect(quietPage.getByRole('region', { name: 'Continue' })).toHaveCount(0);

  await favorites.getByRole('link', { name: 'Board 8' }).click();
  await expect(quietPage).toHaveURL(/\/boards\//);
  await quietPage.goBack();

  await expect(favorites.locator('li')).toHaveCount(5);
});

test('BRD-10 AK3: with "All favourites" pressed should focus the heading of the list, because the button is gone', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 13 }, (_, index) => board(index, { isFavorite: index > 6 })));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'All favourites' }).press('Enter');

  await expect(quietPage.getByRole('heading', { name: 'Favourites' })).toBeFocused();
});

test('BRD-02 AK1: with the teams still on their way should already offer a new board', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/api/teams', async (route) => {
    await isWanted;
    await route.fallback();
  });
  await quietPage.goto('/');
  const create = quietPage.getByRole('button', { name: 'New board' });
  await expect(quietPage.getByRole('link', { name: 'Board 1', exact: true })).toBeVisible();
  // Letters of another typeface are wider.
  await quietPage.evaluate(() => document.fonts.ready);
  const before = await create.boundingBox();

  // Checks that nothing covers it, without creating a board.
  await create.click({ trial: true });

  letCome(undefined);
  await expect(quietPage.getByRole('button', { name: 'New team' })).toBeVisible();
  expect(await create.boundingBox()).toEqual(before);
});

test('BRD-02 AK1: with "New board" should create a named board and open it', async ({
  quietPage,
  api,
}) => {
  const created = board(50, { name: 'Untitled board' });
  const details = detailsOf(created);
  api
    .boards(board(1))
    .on('POST /api/boards', () => ({ status: 201, body: details }))
    .on('GET /api/boards/*', () => ({ body: details }));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'New board' }).click();

  await expect(quietPage).toHaveURL(new RegExp(String(created['id'])));
  const request = api.requests.find(({ method }) => method === 'POST');
  expect(request?.body).toEqual({ name: 'Untitled board', language: 'en' });
});

test('BRD-02 AK1: with the list still on its way should offer both ways to a new board and create one', async ({
  quietPage,
  api,
}) => {
  const created = board(50, { name: 'Untitled board' });
  const details = detailsOf(created);
  const { promise: isWanted, resolve: letItCome } = Promise.withResolvers<undefined>();
  api
    .boards(board(1))
    .on('POST /api/boards', () => ({ status: 201, body: details }))
    .on('GET /api/boards/*', () => ({ body: details }));
  await quietPage.route(/\/api\/boards(\?|$)/, async (route) => {
    if (route.request().method() === 'GET') await isWanted;
    await route.fallback();
  });
  await quietPage.goto('/');
  await expect(quietPage.getByRole('button', { name: 'Start from a template' })).toBeVisible();

  await quietPage.getByRole('button', { name: 'New board' }).click();

  await expect(quietPage).toHaveURL(new RegExp(String(created['id'])));
  const answered = quietPage.waitForResponse(/\/api\/boards(\?|$)/);
  letItCome(undefined);
  await answered;
});

test('BRD-02: with no boards yet should leave the way to a new one to the note', async ({
  quietPage,
  api,
}) => {
  api.boards();

  await quietPage.goto('/');

  await expect(quietPage.getByRole('textbox', { name: 'What is on your mind?' })).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'New board', exact: true })).toHaveCount(0);
});

test('SPR-04 AK2: with German active should name a new board in German', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  await selectOption(quietPage, 'Language', 'Deutsch');
  await quietPage.keyboard.press('Escape');

  await quietPage.getByRole('button', { name: 'Neues Board' }).click();

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body)
    .toEqual({ name: 'Unbenanntes Board', language: 'de' });
});

test('with no boards should invite to the first one', async ({ quietPage, api }) => {
  api.boards();

  await quietPage.goto('/');

  await expect(quietPage.getByRole('textbox', { name: 'What is on your mind?' })).toBeVisible();
  await expectAccessible(quietPage);
});

test('with a failure should say so and recover on the next attempt', async ({ quietPage, api }) => {
  api.on('GET /api/boards', () => problem(503, 'unavailable'));
  await quietPage.goto('/');
  await expect(quietPage.getByRole('alert')).toContainText('not available right now');
  api.boards(board(1));

  await quietPage.getByRole('button', { name: 'Try again' }).click();

  await expect(quietPage.getByRole('link', { name: 'Board 1' })).toBeVisible();
});

test('ZUG-02 AK3: with the person menu should change the person with two clicks', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: /settings/ }).click();
  await quietPage.getByRole('button', { name: 'Jonas Perlich' }).click();

  await expect
    .poll(() => api.requests.find(({ method }) => method === 'POST')?.body)
    .toEqual({ person: 'jonas' });
});

test('ZUG-03 AK1: with "Sign out" should end the session', async ({ quietPage, api }) => {
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();

  await quietPage.getByRole('button', { name: 'Sign out', exact: true }).click();

  await expect(quietPage).toHaveURL('/sign-in');
  expect(api.requests.map(({ path }) => path)).toContain('/auth/logout');
});

/** Keeps the answers to a path back and counts how often somebody has asked for it. */
async function holdBack(page: Page, path: string) {
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  const held = {
    count: 0,
    letCome: () => {
      letCome(undefined);
    },
  };
  await page.route(`**${path}`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    held.count += 1;
    await isWanted;
    return route.fallback();
  });
  return held;
}

test('ZUG-03 AK1: with "Sign out" on a slow server should say so and not ask a second time', async ({
  quietPage,
  api,
}) => {
  await quietPage.goto('/');
  const logout = await holdBack(quietPage, '/auth/logout');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  const signOut = quietPage.getByRole('button', { name: 'Sign out', exact: true });

  await signOut.click();

  await expect(quietPage.getByText('Signing you out …')).toBeVisible();
  await expect(signOut).toBeDisabled();
  // Neither the same button nor another way out of the session.
  await signOut.click({ force: true });
  await quietPage.getByRole('button', { name: 'Jonas Perlich' }).click({ force: true });
  logout.letCome();
  await expect(quietPage).toHaveURL('/sign-in');
  expect(logout.count).toBe(1);
  expect(api.requests.map(({ method, path }) => `${method} ${path}`)).not.toContain(
    'POST /auth/demo',
  );
});

test('ZUG-03 AK1: with a sign-out that fails should let the person try again', async ({
  quietPage,
  api,
}) => {
  await quietPage.goto('/');
  api.on('POST /auth/logout', () => problem(503, 'unavailable'));
  await quietPage.getByRole('button', { name: /settings/ }).click();
  const signOut = quietPage.getByRole('button', { name: 'Sign out', exact: true });

  await signOut.click();

  await expect(quietPage.getByText('not available right now')).toBeVisible();
  await expect(quietPage.getByText('Signing you out …')).toHaveCount(0);
  await expect(signOut).toBeEnabled();
  api.on('POST /auth/logout', () => ({ status: 204 }));
  await signOut.click();
  await expect(quietPage).toHaveURL('/sign-in');
});

test('ZUG-02 AK3: with another person chosen on a slow server should name them and not take a second choice', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  const signIn = await holdBack(quietPage, '/auth/demo');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  const jonas = quietPage.getByRole('button', { name: 'Jonas Perlich' });

  await jonas.click();

  await expect(quietPage.getByText('Signing you in as Jonas Perlich …')).toBeVisible();
  await expect(jonas).toBeDisabled();
  await jonas.click({ force: true });
  const isFresh = quietPage.waitForEvent('load');
  signIn.letCome();
  await isFresh;
  expect(signIn.count).toBe(1);
});

test('with "Download my data" on a slow server should say so and ask only once', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  let asked = 0;
  await quietPage.route('**/api/me/data', async (route) => {
    asked += 1;
    await isWanted;
    await route.fulfill({ json: {} });
  });
  await quietPage.getByRole('button', { name: /settings/ }).click();
  const download = quietPage.getByRole('button', { name: 'Download my data' });

  await download.click();

  await expect(quietPage.getByText('Collecting your data …')).toBeVisible();
  await download.click({ force: true });
  letCome(undefined);
  await expect(download).toBeEnabled();
  await expect(quietPage.getByText('Collecting your data …')).toHaveCount(0);
  expect(asked).toBe(1);
});

test('PER-06 AK1: with the dark scheme chosen should apply and save it', async ({
  quietPage,
  api,
}) => {
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();

  await selectOption(quietPage, 'Colour scheme', 'Dark');

  await expect(quietPage.locator('html')).toHaveClass(/dark/);
  await quietPage.reload();
  await expect(quietPage.locator('html')).toHaveClass(/dark/);
  expect(api.requests.find(({ method }) => method === 'PATCH')?.body).toEqual({
    colorScheme: 'dark',
  });
});

test('PER-09 AK1, SPR-02 AK2, AK3: with another language chosen in the person menu should switch at once', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();

  await selectOption(quietPage, 'Language', 'Deutsch');

  await expect(quietPage.getByRole('combobox', { name: 'Farbschema' })).toBeVisible();
  await expect(quietPage.locator('html')).toHaveAttribute('lang', 'de');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with the overview in the ${colorScheme} scheme should have no violation`, async ({
    quietPage,
    api,
  }) => {
    api.boards(board(1, { present: [persons.jonas] }), board(2));
    await quietPage.emulateMedia({ colorScheme });
    await quietPage.goto('/', { waitUntil: 'networkidle' });
    await expectAccessible(quietPage);

    await quietPage.getByRole('button', { name: /settings/ }).click();
    await expect(quietPage.getByText('Switch person')).toBeVisible();

    await expectAccessible(quietPage);
  });
}

test('BAR-06 AK3, SPR-06 AK1: with 320 px and longer texts should not overflow', async ({
  quietPage,
  api,
}) => {
  api.boards(
    board(1, { name: longName }),
    board(2, { name: 'Donaudampfschifffahrtsgesellschaft'.repeat(2) }),
  );
  await quietPage.setViewportSize({ width: 320, height: 640 });
  await quietPage.goto('/', { waitUntil: 'networkidle' });

  await speak(quietPage, 'qps');

  await expect(quietPage.getByRole('heading', { level: 1 })).toContainText('~');
  expect(await overflow(quietPage)).toBe(0);
});

test('ZUG-11 AK2: with a board only editors may take along should offer the copy to them alone', async ({
  quietPage,
  api,
}) => {
  api.boards(
    board(1, { right: 'edit', exportRight: 'edit' }),
    board(2, { right: 'view', exportRight: 'edit' }),
  );
  await quietPage.goto('/');
  await expect(quietPage.getByRole('link', { name: 'Board 2' })).toBeVisible();

  await quietPage.getByRole('button', { name: 'More actions for Board 1' }).click();

  await expect(quietPage.getByRole('menuitem')).toHaveText(['Rename', 'Duplicate']);
  await expect(quietPage.getByRole('button', { name: 'More actions for Board 2' })).toHaveCount(0);
});
