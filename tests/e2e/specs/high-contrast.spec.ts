import { expect, type Locator, type Page } from '@playwright/test';
import { inBoardMenu, openBoardPage, writeNotes } from '../board-page.ts';
import { test } from '../fixtures.ts';
import { accessList, board, persons, team } from '../mock-api.ts';
import { createBoard, test as realTest } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { chooseColor, openColors } from '../support/colors.ts';

test.use({ asksForCard: true });

const styleOf = (part: Locator, name: string) =>
  part.evaluate((element, wanted) => getComputedStyle(element).getPropertyValue(wanted), name);

/** As if the system asked for few colours with a high contrast. */
async function wantContrast(page: Page): Promise<void> {
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
}

test('BAR-06 AK4: with high contrast should frame every control of the settings and mark what is chosen', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  await quietPage.getByRole('button', { name: 'My settings' }).click();
  const dialog = quietPage.getByRole('dialog', { name: 'My settings' });
  await dialog.getByRole('radio', { name: 'Expert' }).click();
  await expect(dialog.getByRole('switch').first()).toBeVisible();

  await wantContrast(quietPage);

  for (const role of ['radio', 'switch'] as const) {
    const on = dialog.getByRole(role, { checked: true }).first();
    const off = dialog.getByRole(role, { checked: false }).first();
    await expect(on).toHaveCSS('outline-style', 'solid');
    await expect(on).toHaveCSS('outline-width', '2px');
    await expect(off).toHaveCSS('outline-style', 'solid');
    await expect(off).toHaveCSS('outline-width', '1px');
  }
  for (const role of ['searchbox', 'spinbutton'] as const) {
    await expect(dialog.getByRole(role).first()).toHaveCSS('outline-style', 'solid');
  }
  const schemes = dialog
    .getByRole('radiogroup', { name: 'Colour scheme' })
    .locator('[data-slot=item]');
  await expect(schemes.filter({ hasText: /^Same as device$/ })).toHaveCSS('outline-width', '2px');
  await expect(schemes.filter({ hasText: /^Dark$/ })).toHaveCSS('outline-style', 'none');
  await expect(dialog).toHaveCSS('outline-style', 'solid');
});

test('BAR-06 AK4: with high contrast should frame a choice and its list', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1, { name: 'Tool wall' })).on('GET /api/boards/*/access', () => ({
    body: accessList({ person: persons.jonas, right: 'edit' }),
  }));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: 'Share Tool wall' }).first().click();
  const right = quietPage.getByRole('combobox', { name: 'Access for Jonas Perlich' });
  await expect(right).toBeVisible();

  await wantContrast(quietPage);

  await expect(right).toHaveCSS('outline-style', 'solid');
  await right.click();
  await expect(quietPage.getByRole('listbox')).toHaveCSS('border-top-style', 'solid');
});

test('BAR-06 AK4: with high contrast should show where the knob of a switch is', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1));
  await quietPage.goto('/');
  await quietPage.getByRole('button', { name: /settings/ }).click();
  await quietPage.getByRole('button', { name: 'My settings' }).click();
  await quietPage.getByRole('radio', { name: 'Expert' }).click();
  const control = quietPage.getByRole('switch').first();
  await expect(control).toBeVisible();

  await wantContrast(quietPage);

  const knob = await styleOf(control.locator('> *').first(), 'background-color');
  expect(knob).not.toBe(await styleOf(control, 'background-color'));
});

test('BAR-06 AK4: with high contrast should keep the colour of a team', async ({
  quietPage,
  api,
}) => {
  api.boards(board(1)).on('GET /api/teams', () => ({ body: { teams: [team] } }));
  await quietPage.goto('/');
  const mark = quietPage.getByRole('link', { name: team.name, exact: true }).locator('.mark');
  const before = await styleOf(mark, 'background-color');

  await wantContrast(quietPage);

  expect(await styleOf(mark, 'background-color')).toBe(before);
});

if (needsServer) {
  realTest(
    'BAR-06 AK4: with high contrast should give floating bars and menus an edge and keep the colours of paper',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Contrast'));
      await writeNotes(page, 'One');
      const bar = page.getByRole('toolbar', { name: 'Selected objects' });
      const mint = (await openColors(bar))
        .getByRole('button', { name: 'Mint', exact: true })
        .locator('.paper');
      const paper = page.getByRole('toolbar', { name: 'Tools' }).locator('.paper');
      const before = [
        await styleOf(mint, 'background-color'),
        await styleOf(paper, 'background-color'),
      ];

      await wantContrast(page);

      expect([
        await styleOf(mint, 'background-color'),
        await styleOf(paper, 'background-color'),
      ]).toEqual(before);
      await page.keyboard.press('Escape');
      await expect(bar).toHaveCSS('border-top-style', 'solid');
      const view = page.getByRole('toolbar', { name: 'View' });
      await expect(view).toHaveCSS('border-top-style', 'solid');
      await inBoardMenu(page, 'Share');
      await expect(page.getByRole('menu')).toHaveCSS('border-top-style', 'solid');
    },
  );

  realTest(
    'BAR-06 AK2: with a colour chosen should mark it with a tick and name every colour',
    async ({ signIn, baseURL }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Colours'));
      await writeNotes(page, 'One');
      const bar = page.getByRole('toolbar', { name: 'Selected objects' });

      await chooseColor(bar, 'Mint');

      const swatches = (await openColors(bar))
        .getByRole('group', { name: 'Colour' })
        .getByRole('button');
      await expect(swatches.and(page.locator('[aria-pressed=true]'))).toHaveAccessibleName('Mint');
      await expect(swatches.locator('svg')).toHaveCount(1);
      for (const swatch of await swatches.all()) await expect(swatch).toHaveAccessibleName(/\w/);
    },
  );
}
