import { expect } from '@playwright/test';
import { expectAccessible, overflow, selectOption, test } from '../fixtures.ts';
import { speak } from '../language.ts';
import { board, project, team } from '../mock-api.ts';
import {
  others,
  garden,
  many,
  answerTeams,
  placesIn,
  listIn,
  bodiesOf,
  isLeftOf,
  pickTwo,
  answerMoves,
} from '../support/many-boards.ts';

test('BRD-10 AK1: with one team or many should show them beside the boards, and nothing moves once they are there', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 1280, height: 800 });
  const heading = quietPage.getByRole('heading', { level: 1 });
  answerTeams(api, [team]);
  await quietPage.goto('/');
  await expect(placesIn(quietPage).getByRole('link', { name: team.name })).toBeVisible();
  const withOne = await heading.boundingBox();
  // Firefox complains about files for later that a reload stops.
  await quietPage.waitForLoadState('networkidle');
  answerTeams(api, [team, ...others]);
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/api/teams', async (route) => {
    await isWanted;
    await route.fallback();
  });

  await quietPage.reload();
  await expect(heading).toBeVisible();
  const waiting = await heading.boundingBox();
  letCome(undefined);
  await expect(placesIn(quietPage).getByRole('link', { name: 'Sewing room' })).toBeVisible();

  expect(waiting).toEqual(withOne);
  expect(await heading.boundingBox()).toEqual(withOne);
  expect(await isLeftOf(placesIn(quietPage), heading)).toBe(true);
  await expect(placesIn(quietPage).getByRole('link', { name: 'Trash' })).toBeVisible();
});

test('BRD-10 AK1: with a team open beside the boards should show its projects and mark one place', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 1280, height: 800 });
  answerTeams(api, [team, ...others]);
  await quietPage.goto(`/teams/${team.id}`);

  await placesIn(quietPage).getByRole('link', { name: project.name }).click();

  await expect(quietPage).toHaveURL(new RegExp(`project=${project.id}`));
  const current = placesIn(quietPage).locator('[aria-current=page]');
  await expect(current).toHaveText([project.name]);
  await expect(quietPage.getByRole('link', { name: project.name, exact: true })).toHaveCount(1);
});

test('BRD-10 AK1, AK6: with 320 px should reach every team and project without scrolling sideways', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 320, height: 640 });
  answerTeams(api, [team, ...others]);
  await quietPage.goto(`/teams/${team.id}`);
  await quietPage.getByRole('button', { name: team.name, exact: true }).click();
  const places = quietPage.getByRole('dialog');
  await expect(places.getByRole('link', { name: project.name })).toBeVisible();

  await places.getByRole('link', { name: 'Garden' }).click();

  await expect(quietPage.getByRole('heading', { name: 'Garden', level: 1 })).toBeVisible();
  await expect(quietPage.getByRole('dialog')).toHaveCount(0);
  expect(await overflow(quietPage)).toBe(0);
});

test('BRD-10 AK2: with a part of a name typed should show the matches in place of the familiar boards', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]);
  await quietPage.goto('/');
  await expect(quietPage.getByRole('region', { name: 'Continue' })).toBeVisible();

  await quietPage.getByLabel('Filter boards by name').fill('cash');

  const found = quietPage.getByRole('region', { name: 'Boards with “cash”' });
  await expect(found.getByRole('listitem')).toHaveCount(3);
  await expect(found.getByRole('status')).toHaveText('3 boards');
  await expect(quietPage.getByRole('region', { name: 'Continue' })).toHaveCount(0);
});

test('BRD-10 AK2: with nothing found should name the text and lead to the search with it', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]).on('GET /api/search', () => ({
    body: { boards: [], teams: [], projects: [], next: null },
  }));
  await quietPage.goto('/');
  await quietPage.getByLabel('Filter boards by name').fill('zeppelin');
  await expect(quietPage.getByText('No board here has “zeppelin” in its name.')).toBeVisible();

  await quietPage.getByRole('link', { name: 'Search the contents of all boards' }).click();

  await expect(quietPage).toHaveURL('/search?text=zeppelin');
  await expect(quietPage.getByLabel('Search all boards')).toHaveValue('zeppelin');
});

test('BRD-10 AK3: with a filter set should still have it after a visit to a board', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]);
  await quietPage.goto('/');
  await quietPage.getByLabel('Filter boards by name').fill('cash');
  const found = quietPage.getByRole('region', { name: 'Boards with “cash”' });
  await found.getByRole('link', { name: 'Cash plan 2' }).click();
  await expect(quietPage).toHaveURL(/\/boards\//);

  await quietPage.goBack();

  await expect(quietPage.getByLabel('Filter boards by name')).toHaveValue('cash');
  await expect(found.getByRole('listitem')).toHaveCount(3);
});

test('BRD-10 AK6: with the keyboard only should filter and open the first match', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]);
  await quietPage.goto('/');
  await quietPage.getByLabel('Filter boards by name').focus();
  await quietPage.keyboard.type('plan 3');

  await quietPage.keyboard.press('Enter');
  const found = quietPage.getByRole('region', { name: 'Boards with “plan 3”' });
  await expect(found.getByRole('link', { name: 'Cash plan 3' })).toBeFocused();
  await quietPage.keyboard.press('Enter');

  await expect(quietPage).toHaveURL(/\/boards\/.+103$/);
});

test('BRD-10 AK6: with many teams should offer the keyboard a way past them', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 1280, height: 800 });
  answerTeams(api, [team, ...others]);
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'Go to the boards' }).focus();

  await quietPage.keyboard.press('Enter');
  await quietPage.keyboard.press('Tab');

  await expect(quietPage.getByRole('button', { name: 'Start from a template' })).toBeFocused();
});

for (const [count, offered] of [
  [12, 1],
  [11, 0],
] as const) {
  test(`BRD-10 AK7: with ${String(count)} boards should offer ${offered === 1 ? 'list and tiles' : 'no other view'}`, async ({
    quietPage,
    api,
  }) => {
    api.boards(...many.slice(0, count)).prefers({ overviewLayout: 'list' });

    await quietPage.goto('/');

    await expect(quietPage.getByRole('listitem').first()).toBeVisible();
    await expect(quietPage.getByRole('group', { name: 'View' })).toHaveCount(offered);
    await expect(listIn(quietPage).getByRole('article')).toHaveCount(0);
  });
}

test('BRD-10 AK7: with nothing chosen should show tiles, as with few boards', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]);

  await quietPage.goto('/');

  await expect(listIn(quietPage).getByRole('article')).toHaveCount(30);
  await expect(quietPage.getByRole('button', { name: 'Tiles' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('BRD-10 AK7, PER-01: with the list chosen in the own settings should show few boards as a list as well', async ({
  quietPage,
  api,
}) => {
  api.boards(...many.slice(0, 5));
  await quietPage.goto('/');
  const more = quietPage.getByRole('region', { name: 'More boards' });
  await expect(more.getByRole('article')).not.toHaveCount(0);
  await quietPage.getByRole('button', { name: /settings/ }).click();
  await quietPage.getByRole('button', { name: 'My settings' }).click();
  await quietPage
    .getByRole('radiogroup', { name: 'Boards in the overview' })
    .getByText('List', { exact: true })
    .click();

  await quietPage.keyboard.press('Escape');

  await expect(more.getByRole('article')).toHaveCount(0);
  await expect(more.getByRole('listitem').first()).toBeVisible();
  expect(bodiesOf(api, 'PATCH', '/preferences').at(-1)?.body).toEqual({ overviewLayout: 'list' });
});

test('BRD-10 AK7: with tiles chosen should show them at every place, also after a reload', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [team]).prefers({ overviewLayout: 'list' });
  await quietPage.goto('/');

  await quietPage.getByRole('button', { name: 'Tiles' }).click();
  await expect(listIn(quietPage).getByRole('article')).toHaveCount(30);
  expect(bodiesOf(api, 'PATCH', '/preferences').at(-1)?.body).toEqual({ overviewLayout: 'tiles' });
  await quietPage.goto(`/teams/${team.id}`);

  await expect(listIn(quietPage).getByRole('article')).toHaveCount(30);
});

for (const view of ['List', 'Tiles']) {
  test(`BRD-04 AK3, BRD-10 AK7: with several boards picked in the view "${view}" should name for each who gains and loses access, and then move them`, async ({
    quietPage,
    api,
  }) => {
    answerMoves(api);
    await quietPage.goto('/');
    await quietPage.getByRole('button', { name: view, exact: true }).click();
    await pickTwo(quietPage);
    await quietPage.getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = quietPage.getByRole('dialog', { name: 'Move 2 boards' });
    await selectOption(quietPage, 'Place', 'Garden');
    const effects = dialog.getByRole('list', { name: 'What the move changes' });
    await expect(effects.getByRole('listitem')).toHaveText([
      /Cash plan 1.*1 person gains access: Aylin Torun/s,
      /Cash plan 2.*1 person loses access: Jonas Perlich/s,
    ]);

    await dialog.getByRole('button', { name: 'Move 2 boards' }).click();

    await expect(quietPage.getByText('2 boards were moved.')).toBeVisible();
    const place = { type: 'team', team: garden?.id, project: null };
    expect(bodiesOf(api, 'PUT', '/place').map(({ body }) => body)).toEqual([place, place]);
    await expect(quietPage.getByRole('checkbox')).toHaveCount(0);
  });
}

test('BRD-01 AK5: with fast scrolling through many tiles should spread the requests for pictures', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 400 }, (_, index) => board(index)));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'Tiles' }).click();
  await expect(listIn(quietPage).getByRole('article')).toHaveCount(100);
  const startedAt = Date.now();

  for (const card of await listIn(quietPage).getByRole('article').all()) {
    await card.scrollIntoViewIfNeeded();
  }

  const pictures = api.requests.filter(({ path }) => path.endsWith('/preview')).length;
  // Forty at once, then two in a second, counted from before the list was there.
  const seconds = (Date.now() - startedAt) / 1000 + 10;
  expect(pictures).toBeLessThanOrEqual(40 + 2 * seconds);
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [1280, 320]) {
    test(`BAR-08 AK1: with many boards, picked ones and the dialog at ${String(width)} px in the ${colorScheme} scheme should have no violation`, async ({
      quietPage,
      api,
    }) => {
      await quietPage.setViewportSize({ width, height: 900 });
      await quietPage.emulateMedia({ colorScheme });
      answerMoves(api);
      await quietPage.goto('/');
      await expect(listIn(quietPage).getByRole('listitem')).toHaveCount(30);
      await expectAccessible(quietPage);
      await pickTwo(quietPage);
      await expectAccessible(quietPage);

      await quietPage.getByRole('button', { name: 'Move', exact: true }).click();
      await selectOption(quietPage, 'Place', 'Garden');
      await expect(quietPage.getByRole('dialog').getByRole('listitem')).toHaveCount(2);

      await expectAccessible(quietPage);
    });
  }
}

test('BAR-06 AK3, SPR-06 AK1: with many boards, longer texts and 320 px should not overflow', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 320, height: 640 });
  answerTeams(api, [team, ...others]);
  await quietPage.goto('/');
  await pickTwo(quietPage);

  await speak(quietPage, 'qps');

  await expect(quietPage.getByRole('heading', { level: 1 })).toContainText('~');
  expect(await overflow(quietPage)).toBe(0);
});
