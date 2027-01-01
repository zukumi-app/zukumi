import { expect } from '@playwright/test';
import { test } from '../fixtures.ts';
import { board, problem, team } from '../mock-api.ts';
import { answerTeams } from '../support/many-boards.ts';

test('BRD-01 AK3: with several boards should list the others below the last one, those opened lately first', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 13 }, (_, index) => board(index)));

  await quietPage.goto('/');

  await expect(quietPage.getByRole('region', { name: 'Continue' })).toContainText('Board 0');
  const all = quietPage.getByRole('region', { name: 'All boards' });
  await expect(all.getByRole('listitem')).toHaveCount(12);
  await expect(all.getByRole('listitem').first()).toContainText('Board 1');
  await expect(quietPage.getByRole('region')).toHaveCount(2);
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
  await expect(all.locator('li')).toHaveCount(119);
  await expect(all.getByRole('status')).toHaveText('120 boards');
  await expect(all.getByRole('button', { name: 'Show more boards' })).toHaveCount(0);
});

for (const [order, address, count] of [
  ['the usual order', '/', 199],
  ['the order by name', '/?sort=name', 200],
] as const) {
  test(`BRD-10 AK4: with a board from a later page visited in ${order} should come back to the same place`, async ({
    quietPage,
    api,
  }) => {
    const boards = Array.from({ length: 220 }, (_, index) => board(index + 1));
    api.boards(...boards).on('GET /api/boards/*', () => {
      // The visit makes it the board opened last.
      const latest = board(150, { visitedAt: new Date().toISOString() });
      api.boards(latest, ...boards.filter(({ id }) => id !== latest['id']));
      return problem(404, 'not_found');
    });
    await quietPage.goto(address);
    const all = quietPage.getByRole('region', { name: 'All boards' });
    await all.getByRole('button', { name: 'Show more boards' }).click();
    const opened = all.getByRole('link', { name: 'Board 150', exact: true });
    await opened.scrollIntoViewIfNeeded();
    const neighbour = all.getByRole('link', { name: 'Board 149', exact: true });
    // Waits until the rows that have just come into sight have their real height.
    await opened.hover();
    const before = await neighbour.boundingBox();

    await opened.click();
    await expect(quietPage).toHaveURL(/\/boards\//);
    await quietPage.goBack();

    await expect(quietPage.getByRole('region', { name: 'Continue' })).toContainText('Board 150');
    await expect(all.locator('li')).toHaveCount(count);
    await expect(neighbour).toBeInViewport();
    await expect
      .poll(async () => {
        const after = await neighbour.boundingBox();
        return Math.abs((after?.y ?? 0) - (before?.y ?? 0));
      })
      .toBeLessThanOrEqual(1);
  });
}

test('BRD-10 AK4: with the list failing once after a visit should come back to the same place on another try', async ({
  quietPage,
  api,
}) => {
  const boards = Array.from({ length: 220 }, (_, index) => board(index + 1));
  api.boards(...boards).on('GET /api/boards/*', () => {
    api.on('GET /api/boards', () => problem(503, 'unavailable'));
    return problem(404, 'not_found');
  });
  await quietPage.goto('/?sort=name');
  const all = quietPage.getByRole('region', { name: 'All boards' });
  await all.getByRole('button', { name: 'Show more boards' }).click();
  const opened = all.getByRole('link', { name: 'Board 150', exact: true });
  await opened.scrollIntoViewIfNeeded();
  await opened.click();
  await expect(quietPage).toHaveURL(/\/boards\//);
  await quietPage.goBack();
  // The board has offered another try as well.
  await expect(
    quietPage.getByRole('heading', { name: 'Your boards could not be loaded' }),
  ).toBeVisible();
  api.boards(...boards);

  await quietPage.getByRole('button', { name: 'Try again' }).click();

  await expect(all.locator('li')).toHaveCount(200);
  await expect(all.getByRole('link', { name: 'Board 149', exact: true })).toBeInViewport();
});

test('BRD-10 AK4: with the list back after a visit should show the old place from the first picture on', async ({
  quietPage,
  api,
}) => {
  api
    .boards(...Array.from({ length: 220 }, (_, index) => board(index + 1)))
    .on('GET /api/boards/*', () => problem(404, 'not_found'));
  await quietPage.goto('/?sort=name');
  const all = quietPage.getByRole('region', { name: 'All boards' });
  await all.getByRole('button', { name: 'Show more boards' }).click();
  const opened = all.getByRole('link', { name: 'Board 150', exact: true });
  await opened.scrollIntoViewIfNeeded();
  await opened.hover();
  const before = await opened.boundingBox();
  await opened.click();
  await expect(quietPage).toHaveURL(/\/boards\//);
  // Reads the place after each picture, not before it is drawn.
  const places = await quietPage.evaluateHandle(() => {
    const seen: number[] = [];
    const look = (): void => {
      const entry = [...document.querySelectorAll('li a')].find(
        ({ textContent }) => textContent.trim() === 'Board 150',
      );
      if (entry !== undefined) seen.push(entry.getBoundingClientRect().y);
      requestAnimationFrame(() => {
        setTimeout(look);
      });
    };
    look();
    return seen;
  });

  await quietPage.goBack();

  await expect.poll(() => places.evaluate((seen) => seen.length)).toBeGreaterThan(5);
  const seen = await places.jsonValue();
  const shifts = seen.map((y) => Math.abs(y - (before?.y ?? 0)));
  expect(Math.max(...shifts)).toBeLessThanOrEqual(1);
});

test('BRD-10 AK4: with another choice after a failed return should not go to the old place later', async ({
  quietPage,
  api,
}) => {
  const boards = Array.from({ length: 220 }, (_, index) => board(index + 1));
  let isBroken = false;
  api.boards(...boards).on('GET /api/boards/*', () => {
    isBroken = true;
    return problem(404, 'not_found');
  });
  await quietPage.route(/\/api\/boards\?.*cursor=/, (route) =>
    isBroken ? route.abort() : route.fallback(),
  );
  await quietPage.goto('/?sort=name');
  const all = quietPage.getByRole('region', { name: 'All boards' });
  await all.getByRole('button', { name: 'Show more boards' }).click();
  const opened = all.getByRole('link', { name: 'Board 190', exact: true });
  await opened.scrollIntoViewIfNeeded();
  await opened.click();
  await expect(quietPage).toHaveURL(/\/boards\//);
  await quietPage.goBack();
  await expect(all.getByRole('button', { name: 'Try again' })).toBeVisible();
  isBroken = false;
  // All of them match, so the other list is not complete either.
  const field = quietPage.getByRole('searchbox', { name: 'Search boards' });
  await field.fill('Board');
  const found = quietPage.getByRole('region', { name: 'Boards with “Board”' });
  await expect(found.getByRole('button', { name: 'Show more boards' })).toBeVisible();
  await field.fill('');

  await all.getByRole('button', { name: 'Show more boards' }).click();

  const next = all.getByRole('link', { name: 'Board 101', exact: true });
  await expect(next).toBeFocused();
  // Until the list would have been put back to the old place.
  await quietPage.evaluate(async () => {
    for (let frame = 0; frame < 4; frame += 1) {
      await new Promise((resolve) => {
        requestAnimationFrame(resolve);
      });
    }
  });
  await expect(next).toBeInViewport();
});

test('BRD-10 AK4: with more asked for during the return should wait and keep the focus', async ({
  quietPage,
  api,
}) => {
  api
    .boards(...Array.from({ length: 150 }, (_, index) => board(index + 1)))
    .on('GET /api/boards/*', () => problem(404, 'not_found'));
  let asked = 0;
  let held = Promise.resolve();
  await quietPage.route(/\/api\/boards\?.*cursor=/, async (route) => {
    asked += 1;
    await held;
    await route.fallback();
  });
  await quietPage.goto('/');
  const all = quietPage.getByRole('region', { name: 'All boards' });
  const more = all.getByRole('button', { name: 'Show more boards' });
  await more.click();
  await all.getByRole('link', { name: 'Board 140', exact: true }).click();
  await expect(quietPage).toHaveURL(/\/boards\//);
  const { promise, resolve: letGo } = Promise.withResolvers<undefined>();
  held = promise.then(() => undefined);
  await quietPage.goBack();

  await expect(more).toHaveAttribute('aria-disabled', 'true');
  await more.press('Enter');
  await expect(more).toBeFocused();
  letGo(undefined);

  await expect(all.locator('li')).toHaveCount(149);
  await expect(all.getByRole('link', { name: 'Board 101', exact: true })).toBeFocused();
  await expect(all.getByRole('link', { name: 'Board 139', exact: true })).toBeInViewport();
  expect(asked).toBe(2);
});

test('BRD-10 AK4: with the search field chosen while more boards load should leave the focus there', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 120 }, (_, index) => board(index + 1)));
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  await quietPage.route(/\/api\/boards\?.*cursor=/, async (route) => {
    await held;
    await route.fallback();
  });
  await quietPage.goto('/');
  const all = quietPage.getByRole('region', { name: 'All boards' });
  await all.getByRole('button', { name: 'Show more boards' }).click();
  const field = quietPage.getByRole('searchbox', { name: 'Search boards' });
  await field.focus();

  letGo(undefined);

  await expect(all.locator('li')).toHaveCount(119);
  await expect(field).toBeFocused();
});

test('BRD-10 AK3: with Enter before the first matches are there should focus the first one once it is', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 13 }, (_, index) => board(index + 1)));
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  await quietPage.route(/\/api\/boards\?.*text=/, async (route) => {
    await held;
    await route.fallback();
  });
  await quietPage.goto('/?text=board');
  const field = quietPage.getByRole('searchbox', { name: 'Search boards' });

  await field.press('Enter');
  await expect(field).toBeFocused();
  letGo(undefined);

  await expect(quietPage.getByRole('link', { name: 'Board 1', exact: true })).toBeFocused();
});

test('BRD-10 AK3: with only favourites chosen should still show them after a visit to a board', async ({
  quietPage,
  api,
}) => {
  api
    .boards(...Array.from({ length: 13 }, (_, index) => board(index, { isFavorite: index > 7 })))
    .on('GET /api/boards/*', () => problem(404, 'not_found'));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'Favourites', exact: true }).click();
  const favorites = quietPage.getByRole('region', { name: 'Favourites' });
  await expect(favorites.locator('li')).toHaveCount(5);

  await favorites.getByRole('link', { name: 'Board 8' }).click();
  await expect(quietPage).toHaveURL(/\/boards\//);
  await quietPage.goBack();

  await expect(favorites.locator('li')).toHaveCount(5);
});

test('BRD-10 AK3: with the switch for favourites pressed twice should show them and then all boards again', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 13 }, (_, index) => board(index, { isFavorite: index > 6 })));
  await quietPage.goto('/');

  const favorites = quietPage.getByRole('button', { name: 'Favourites', exact: true });
  await favorites.press('Enter');
  await expect(favorites).toHaveAttribute('aria-pressed', 'true');
  await expect(
    quietPage.getByRole('region', { name: 'Favourites' }).getByRole('listitem'),
  ).toHaveCount(6);
  await expect(favorites).toBeFocused();

  await favorites.press('Enter');

  await expect(
    quietPage.getByRole('region', { name: 'All boards' }).getByRole('listitem'),
  ).toHaveCount(12);
  await expect(quietPage).toHaveURL('/');
});

test('BRD-10 AK3: with no favourites should offer no switch for them', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1), board(2));

  await quietPage.goto('/');

  await expect(quietPage.getByRole('region', { name: 'All boards' })).toBeVisible();
  await expect(quietPage.getByRole('button', { name: 'Favourites', exact: true })).toHaveCount(0);
});

test('BRD-10 AK2: with a text that has matches should offer the search in all contents as well', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]);
  await quietPage.goto('/');

  await quietPage.getByRole('searchbox', { name: 'Search boards' }).fill('cash');

  const found = quietPage.getByRole('region', { name: 'Boards with “cash”' });
  await expect(found.getByRole('listitem')).toHaveCount(3);
  await expect(
    found.getByRole('link', { name: 'Search the contents of all boards' }),
  ).toHaveAttribute('href', '/search?text=cash');
});

test('SVE-02: with boards on the page should offer one search, and on other pages the link in the header', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1), board(2));
  await quietPage.goto('/');
  const link = quietPage.getByRole('banner').getByRole('link', { name: 'Search' });

  await expect(quietPage.getByRole('searchbox')).toHaveCount(1);
  await expect(link).toHaveCount(0);
  await quietPage.goto('/help');

  await expect(link).toBeVisible();
});
