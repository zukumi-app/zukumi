import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, showBoard, writeNotes } from '../board-page.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, test } from '../real-server.ts';
import { boxOf, tools } from '../support/layout.ts';

const more = (page: Page): Locator => tools(page).getByRole('button', { name: 'Insert more' });
const blocks = (page: Page): Locator => page.getByRole('group', { name: 'Insert more' });
const list = (page: Page): Locator => page.getByRole('dialog', { name: 'Notes from a list' });
const lines = (page: Page): Locator => page.getByRole('textbox', { name: 'One line per note' });
const banner = (page: Page): Locator => page.getByRole('banner');

async function openBlock(page: Page, name: string): Promise<void> {
  await more(page).click();
  await blocks(page).getByRole('button', { name, exact: true }).click();
}

/** A free place of the board, away from every bar and panel. */
async function clickBoard(page: Page): Promise<void> {
  const canvas = await boxOf(page.locator('[data-area=canvas]'));
  await page.mouse.click(canvas.x + 60, canvas.y + canvas.height / 2);
}

const atToolbar = [
  { name: 'the plus', open: (page: Page) => more(page).click(), part: blocks },
  {
    name: 'the link',
    open: (page: Page) => openBlock(page, 'Link card'),
    part: (page: Page) => page.getByRole('form', { name: 'Link card' }),
  },
  {
    name: 'the stickers',
    open: (page: Page) => openBlock(page, 'Sticker'),
    part: (page: Page) => page.getByRole('group', { name: 'Sticker', exact: true }),
  },
  {
    name: 'the shapes',
    open: (page: Page) => tools(page).getByRole('button', { name: 'Shape' }).click(),
    part: (page: Page) => page.getByRole('group', { name: 'Choose a shape' }),
  },
  {
    name: 'the empty list',
    open: (page: Page) => openBlock(page, 'Notes from a list'),
    part: list,
  },
] as const;

for (const { name, open, part } of atToolbar) {
  test(`BAR-04 AK3: with a click on the board should close ${name}`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Click beside'));
    await writeNotes(page, 'One');
    await open(page);
    await expect(part(page)).toBeVisible();

    await clickBoard(page);

    await expect(part(page)).toHaveCount(0);
  });

  test(`BAR-04 AK3: with Escape and the focus on the board should close ${name} and stay there`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Escape outside'));
    await writeNotes(page, 'One');
    await open(page);
    await expect(part(page)).toBeVisible();
    await objectOn(page, /^Note/).focus();

    await page.keyboard.press('Escape');

    await expect(part(page)).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        document.activeElement?.closest('[data-area]')?.getAttribute('data-area'),
      ),
    ).toBe('canvas');
  });
}

for (const { name, open, part } of atToolbar.slice(0, 3)) {
  test(`BAR-04 AK3: with Escape inside should close ${name} and lead back to the plus`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Escape inside'));
    await writeNotes(page, 'One');
    await open(page);
    await part(page).getByRole('textbox').or(part(page).getByRole('searchbox')).first().focus();

    await page.keyboard.press('Escape');

    await expect(part(page)).toHaveCount(0);
    await expect(more(page)).toBeFocused();
  });
}

test('NOT-06 AK3: with lines in the list and a click on the board should keep them', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Lines stay'));
  await writeNotes(page, 'One');
  await openBlock(page, 'Notes from a list');
  await lines(page).fill('Bread\nMilk');
  await expect(list(page).getByText('2 notes')).toBeVisible();

  await clickBoard(page);

  await expect(lines(page)).toHaveValue('Bread\nMilk');
  await lines(page).press('Escape');
  await expect(list(page)).toHaveCount(0);
  await openBlock(page, 'Notes from a list');
  await expect(lines(page)).toHaveValue('Bread\nMilk');
});

for (const [name, role] of [
  ['More', 'menu'],
  ['Workshop', 'dialog'],
] as const) {
  test(`BAR-04 AK3: with "${name}" open in the header should close it with a click on the board and with Escape`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Header'));
    await writeNotes(page, 'One');
    const button = banner(page).getByRole('button', { name, exact: true });
    await button.click();
    await expect(page.getByRole(role)).toBeVisible();

    await clickBoard(page);
    await expect(page.getByRole(role)).toHaveCount(0);
    await button.click();
    await expect(page.getByRole(role)).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(page.getByRole(role)).toHaveCount(0);
  });
}

test('OBJ-12 AK1: with a sticker dragged out of the menu should still put it on the board', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Drag out'));
  await writeNotes(page, 'One');
  await openBlock(page, 'Sticker');
  const sticker = await boxOf(
    page.getByRole('group', { name: 'Sticker', exact: true }).getByRole('button').first(),
  );
  const canvas = await boxOf(page.locator('[data-area=canvas]'));

  await page.mouse.move(sticker.x + sticker.width / 2, sticker.y + sticker.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 200, canvas.y + 200, { steps: 8 });
  await page.mouse.up();

  // The panel stays open for the next sticker, and has the same name.
  await expect(page.locator('[data-object]')).toHaveCount(2);
});

const besides = [
  {
    name: 'the list',
    open: async (page: Page) => {
      await openBlock(page, 'Notes from a list');
      await lines(page).fill('Bread');
    },
    part: list,
  },
  {
    name: 'the comments',
    open: (page: Page) =>
      banner(page)
        .getByRole('button', { name: /^Comments/ })
        .click(),
    part: (page: Page) => page.getByRole('complementary', { name: 'Comments' }),
  },
  {
    name: 'the search',
    open: (page: Page) =>
      page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f'),
    part: (page: Page) => page.locator('[data-area=panel]'),
  },
] as const;

for (const side of ['bottom', 'top'] as const) {
  for (const { name, open, part } of besides) {
    test(`PER-02 AK2: with the toolbar at the ${side} and the plus opened should leave ${name} as high as before`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await mira.newPage();
      await page.setViewportSize({ width: 1440, height: 900 });
      await ownPreferences(page, { toolbarSide: side });
      await showBoard(page, await createBoard(mira, baseURL, 'Beside'));
      await writeNotes(page, 'One');
      await open(page);
      const before = await boxOf(part(page));

      await more(page).click();
      await expect(blocks(page)).toBeVisible();

      await expect.poll(() => boxOf(part(page))).toEqual(before);
    });
  }
}

for (const width of [390, 900]) {
  test(`PER-02 AK2: with ${String(width)} pixels should show either the plus or the panel and keep what is typed`, async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'One of both'));
    await writeNotes(page, 'One');
    await page.setViewportSize({ width, height: 844 });
    await openBlock(page, 'Notes from a list');
    await lines(page).fill('Bread');

    await more(page).click();
    await expect(blocks(page)).toBeVisible();
    await expect(lines(page)).toBeHidden();
    await page.keyboard.press('Escape');

    await expect(blocks(page)).toHaveCount(0);
    await expect(lines(page)).toBeVisible();
    await expect(lines(page)).toHaveValue('Bread');
  });
}

test('BAR-04 AK3: with Escape on an entry of the plus should close only the plus and lead back to it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'One at a time'));
  await writeNotes(page, 'One');
  await openBlock(page, 'Notes from a list');
  await lines(page).fill('Bread');
  await more(page).click();
  await blocks(page).getByRole('button', { name: 'Sticker', exact: true }).focus();

  await page.keyboard.press('Escape');

  await expect(blocks(page)).toHaveCount(0);
  await expect(more(page)).toBeFocused();
  await expect(lines(page)).toHaveValue('Bread');
});

test('PER-02 AK2: with 390 pixels and the search opened over the plus should show the search', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Search wins'));
  await writeNotes(page, 'One');
  await page.setViewportSize({ width: 390, height: 844 });
  await more(page).click();
  await expect(blocks(page)).toBeVisible();

  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');

  await expect(blocks(page)).toHaveCount(0);
  await expect(page.locator('[data-area=panel]')).toBeVisible();
});

test('PER-03, ZFL-11 AK1: with the note taken out of the toolbar should find it under the plus at once', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await mira.newPage();
  await ownPreferences(page, { tools: ['select', 'shape', 'frame'] });
  await showBoard(page, await createBoard(mira, baseURL, 'Own tools'));
  await more(page).click();
  const entry = (name: string): Locator => blocks(page).getByRole('button', { name, exact: true });

  await expect(entry('Note')).toBeVisible();
  await expect(entry('Text')).toBeVisible();
  await expect(entry('Shape')).toHaveCount(0);
  await expect(entry('Frame')).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search' }).fill('shape');
  await expect(entry('Shape in the toolbar')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search' }).fill('');
  await entry('Note').click();

  await expect(more(page)).toHaveAttribute('aria-current', 'true');
});

test('PER-03, ZFL-11 AK1: with "Customise toolbar" chosen should open the tools in the settings and return', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Customise'));
  await writeNotes(page, 'One');
  await more(page).click();

  await blocks(page).getByRole('button', { name: 'Customise toolbar' }).click();

  const settings = page.getByRole('dialog');
  await expect(settings.getByRole('checkbox', { name: 'Shape' })).toBeVisible();
  await expect(blocks(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(more(page)).toBeFocused();
});
