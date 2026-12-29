import { expect, type Page } from '@playwright/test';
import { tooSmall } from '../board-page.ts';
import { expectAccessible, overflow, test } from '../fixtures.ts';
import { team } from '../mock-api.ts';
import { answerTeams, bodiesOf, listIn, phoneChoice, pickTwo } from '../support/many-boards.ts';

const menu = (page: Page) => page.getByRole('menu', { name: 'Filter, sort and select' });
const option = (page: Page, name: string) =>
  menu(page).getByRole('menuitemcheckbox', { name, exact: true });

test.beforeEach(async ({ quietPage, api }) => {
  answerTeams(api, [team]);
  await quietPage.setViewportSize({ width: 390, height: 844 });
  await quietPage.goto('/');
});

for (const width of [390, 360]) {
  test(`BAR-06, BRD-10 AK2: with a phone ${String(width)} px wide should show one button for everything that arranges the boards`, async ({
    quietPage,
  }) => {
    await quietPage.setViewportSize({ width, height: 740 });
    await expect(phoneChoice(quietPage)).toBeVisible();
    await expect(listIn(quietPage).getByRole('combobox')).toHaveCount(0);
    await expect(listIn(quietPage).getByRole('group', { name: 'View' })).toHaveCount(0);

    await phoneChoice(quietPage).click();

    await expect(option(quietPage, 'All boards')).toBeChecked();
    await expect(option(quietPage, 'Name')).toBeChecked();
    await expect(option(quietPage, 'Tiles')).toBeChecked();
    await expect(menu(quietPage)).toBeInViewport({ ratio: 1 });
    expect(await tooSmall(quietPage, 24)).toEqual([]);
    expect(await overflow(quietPage)).toBe(0);
    await expectAccessible(quietPage, true);
  });
}

test('BRD-10 AK2: with an order chosen on a phone should keep it in the address', async ({
  quietPage,
}) => {
  await phoneChoice(quietPage).click();

  await option(quietPage, 'Last opened').click();

  await expect(quietPage).toHaveURL(/sort=visited/);
  await expect(menu(quietPage)).toHaveCount(0);
  await expect(phoneChoice(quietPage)).toBeFocused();
});

test('BRD-10 AK7: with the list chosen on a phone should show and remember it', async ({
  quietPage,
  api,
}) => {
  await phoneChoice(quietPage).click();

  await option(quietPage, 'List').click();

  await expect(listIn(quietPage).getByRole('article')).toHaveCount(0);
  expect(bodiesOf(api, 'PATCH', '/preferences').at(-1)?.body).toEqual({ overviewLayout: 'list' });
});

test('BRD-04 AK3: with picking ended on a phone should lead the focus back to where it began', async ({
  quietPage,
}) => {
  await pickTwo(quietPage);

  await quietPage.getByRole('button', { name: 'Done selecting' }).click();

  await expect(phoneChoice(quietPage)).toBeFocused();
  await expect(quietPage.getByRole('checkbox')).toHaveCount(0);
});
