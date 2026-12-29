import { expect, type Page } from '@playwright/test';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { speak } from '../language.ts';
import { board, project, team } from '../mock-api.ts';
import {
  answerTeams,
  bodiesOf,
  isAbove,
  isLeftOf,
  listIn,
  many,
  others,
  placesIn,
  sixTeams,
} from '../support/many-boards.ts';

const fiveTeams = [team, ...others];
const wide = { width: 1280, height: 800 };
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const arrange = (page: Page) => page.getByRole('button', { name: 'Filter, sort and select' });

/** In the font of the page, which is a little wider than the one before it. */
async function placeOfTitle(page: Page): Promise<unknown> {
  await page.evaluate(() => document.fonts.ready);
  return title(page).boundingBox();
}

async function chooseTeams(page: Page, option: string): Promise<void> {
  await page.getByRole('button', { name: /settings/ }).click();
  await page.getByRole('button', { name: 'My settings' }).click();
  await page
    .getByRole('radiogroup', { name: 'Teams beside the boards' })
    .getByText(option, { exact: true })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('BRD-10 AK1: with up to five teams should show them in a row above the boards', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize(wide);
  answerTeams(api, fiveTeams);

  await quietPage.goto('/');

  await expect(placesIn(quietPage).getByRole('link')).toHaveCount(6);
  expect(await isAbove(placesIn(quietPage), title(quietPage))).toBe(true);
  await expect(quietPage.getByRole('link', { name: 'Trash' })).toBeVisible();
});

test('BRD-10 AK1: with no team should begin with the greeting and offer to create one below the boards', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize(wide);
  answerTeams(api, []).boards(board(1));

  await quietPage.goto('/');

  const create = quietPage.getByRole('button', { name: 'New team' });
  await expect(create).toBeVisible();
  await expect(quietPage.getByRole('link', { name: 'Trash' })).toBeVisible();
  await expect(placesIn(quietPage)).toHaveCount(0);
  const only = quietPage.getByRole('link', { name: 'Board 1', exact: true });
  expect(await isAbove(only, create)).toBe(true);
});

test('BRD-10 AK1: with the first team created should open it and show it above the boards from then on', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, [])
    .boards(board(1))
    .on('POST /api/teams', () => {
      api.on('GET /api/teams', () => ({ body: { teams: [team] } }));
      return { status: 201, body: team };
    });
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'New team' }).click();
  await quietPage.getByRole('dialog').getByLabel('Name').fill(team.name);
  await quietPage.getByRole('button', { name: 'Create team' }).click();
  await expect(title(quietPage)).toHaveText(team.name);

  await placesIn(quietPage).getByRole('link', { name: 'Overview', exact: true }).click();

  await expect(title(quietPage)).not.toHaveText(team.name);
  await expect(placesIn(quietPage).getByRole('link', { name: team.name })).toBeVisible();
});

test('BRD-10 AK1: with six teams should show them beside the boards, and nothing moves once they are there', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize(wide);
  answerTeams(api, sixTeams);
  await quietPage.goto('/');
  await expect(placesIn(quietPage).getByRole('link', { name: 'Bicycles' })).toBeVisible();
  const before = await placeOfTitle(quietPage);
  // Firefox complains about files for later that a reload stops.
  await quietPage.waitForLoadState('networkidle');
  const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
  await quietPage.route('**/api/teams', async (route) => {
    await isWanted;
    await route.fallback();
  });

  await quietPage.reload();
  await expect(title(quietPage)).toBeVisible();
  const waiting = await placeOfTitle(quietPage);
  letCome(undefined);
  await expect(placesIn(quietPage).getByRole('link', { name: 'Bicycles' })).toBeVisible();

  expect([waiting, await placeOfTitle(quietPage)]).toEqual([before, before]);
  expect(await isLeftOf(placesIn(quietPage), title(quietPage))).toBe(true);
  await expect(placesIn(quietPage).getByRole('link', { name: 'Trash' })).toBeVisible();
});

test('BRD-10 AK1: with a sixth team created should keep the row until the page opens again', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize(wide);
  const sixth = sixTeams.at(-1);
  answerTeams(api, fiveTeams).on('POST /api/teams', () => {
    api.on('GET /api/teams', () => ({ body: { teams: sixTeams } }));
    return { status: 201, body: sixth };
  });
  await quietPage.goto('/');
  await placesIn(quietPage).getByRole('button', { name: 'New team' }).click();
  await quietPage.getByRole('dialog').getByLabel('Name').fill('Bicycles');
  await quietPage.getByRole('button', { name: 'Create team' }).click();
  await expect(title(quietPage)).toHaveText('Bicycles');
  await expect(placesIn(quietPage).getByRole('link', { name: 'Bicycles' })).toBeVisible();
  const isRow = await isAbove(placesIn(quietPage), title(quietPage));
  await quietPage.waitForLoadState('networkidle');

  await quietPage.reload();

  await expect(placesIn(quietPage).getByRole('link', { name: 'Bicycles' })).toBeVisible();
  expect(isRow).toBe(true);
  expect(await isLeftOf(placesIn(quietPage), title(quietPage))).toBe(true);
});

test('BRD-10 AK1, PER-01: with "Always" and "Never" chosen should follow at once', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize(wide);
  answerTeams(api, [team]);
  await quietPage.goto('/');

  await chooseTeams(quietPage, 'Always');
  const isBeside = await isLeftOf(placesIn(quietPage), title(quietPage));
  await chooseTeams(quietPage, 'Never');
  const isRow = await isAbove(placesIn(quietPage), title(quietPage));

  expect([isBeside, isRow]).toEqual([true, true]);
  expect(bodiesOf(api, 'PATCH', '/preferences').map(({ body }) => body)).toEqual([
    { overviewTeams: 'always' },
    { overviewTeams: 'never' },
  ]);
});

test('BRD-10 AK1: with the teams in a row should show the projects of the open one below', async ({
  quietPage,
  api,
}) => {
  answerTeams(api, fiveTeams);
  await quietPage.goto(`/teams/${team.id}`);

  await placesIn(quietPage).getByRole('link', { name: project.name }).click();

  await expect(quietPage).toHaveURL(new RegExp(`project=${project.id}`));
  await expect(placesIn(quietPage).locator('[aria-current=page]')).toHaveText([project.name]);
});

test('BRD-10 AK7: with more than 50 boards should show a list until tiles are chosen', async ({
  quietPage,
  api,
}) => {
  api.boards(...Array.from({ length: 51 }, (_, index) => board(index + 1)));
  await quietPage.goto('/');
  await expect(listIn(quietPage).getByRole('listitem')).toHaveCount(51);
  await expect(listIn(quietPage).getByRole('article')).toHaveCount(0);

  await quietPage.getByRole('button', { name: 'Tiles' }).click();

  await expect(listIn(quietPage).getByRole('article')).toHaveCount(51);
  expect(bodiesOf(api, 'PATCH', '/preferences').at(-1)?.body).toEqual({ overviewLayout: 'tiles' });
});

test('BRD-10 AK2, AK6: with a few boards should reach the filter with the keyboard and take it back', async ({
  quietPage,
  api,
}) => {
  api.boards(...many.slice(0, 5));
  await quietPage.goto('/');
  await arrange(quietPage).focus();

  await quietPage.keyboard.press('Enter');
  await quietPage.getByLabel('Filter boards by name').fill('cash');
  const found = quietPage.getByRole('region', { name: 'Boards with “cash”' });
  await expect(found.getByRole('listitem')).toHaveCount(3);
  await arrange(quietPage).press('Enter');

  await expect(quietPage.getByLabel('Filter boards by name')).toHaveCount(0);
  await expect(quietPage.getByRole('region', { name: 'Continue' })).toBeVisible();
  await expect(quietPage).toHaveURL('/');
  await expect(arrange(quietPage)).toBeFocused();
});

test('BAR-06 AK3, SPR-06 AK1: with a few boards, longer texts and 320 px should not overflow', async ({
  quietPage,
  api,
}) => {
  await quietPage.setViewportSize({ width: 320, height: 640 });
  answerTeams(api, fiveTeams).boards(...many.slice(0, 5));
  await quietPage.goto('/');
  await expect(arrange(quietPage)).toBeVisible();

  await speak(quietPage, 'qps');

  await expect(title(quietPage)).toContainText('~');
  expect(await overflow(quietPage)).toBe(0);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`BAR-08 AK1: with five teams in a row and the filter open at 320 px in the ${colorScheme} scheme should have no violation`, async ({
    quietPage,
    api,
  }) => {
    await quietPage.setViewportSize({ width: 320, height: 640 });
    await quietPage.emulateMedia({ colorScheme });
    answerTeams(api, fiveTeams).boards(...many.slice(0, 5));
    await quietPage.goto('/');
    await expect(placesIn(quietPage).getByRole('link', { name: 'Garden' })).toBeVisible();
    await expectAccessible(quietPage);

    await arrange(quietPage).click();

    await expect(listIn(quietPage).getByRole('listitem')).toHaveCount(5);
    await expectAccessible(quietPage);
    expect(await overflow(quietPage)).toBe(0);
  });
}
