import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, settledCenterOf } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { dialogOf, download, openExport } from '../support/export.ts';

const table = (page: Page): Locator => objectOn(page, /^Table/);
const field = (page: Page): Locator => page.getByRole('textbox', { name: /^Table/ });
const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const textStyle = (page: Page): Locator =>
  bar(page).getByRole('button', { name: 'Text style', exact: true });
const heightOf = async (page: Page): Promise<number> =>
  Math.round((await table(page).boundingBox())?.height ?? 0);

/** A board with a new table that is being written in. */
async function write(page: Page, ...texts: string[]): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(field(page)).toBeFocused();
  for (const [at, text] of texts.entries()) {
    if (at > 0) await page.keyboard.press('Tab');
    await page.keyboard.type(text);
  }
}

test('OBJ-08 AK6: with a size chosen while writing should change this cell only, and keep it', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Table');
  const page = await openBoardPage(mira, board);
  await write(page, 'Name');
  const before = await heightOf(page);
  const sizeOfLetters = (): Promise<string> =>
    field(page).evaluate((element) => getComputedStyle(element).fontSize);
  const usual = await sizeOfLetters();

  await page.getByRole('button', { name: 'Text size: 26' }).click();
  await page.getByRole('button', { name: '64', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Text size: 64' })).toBeVisible();
  await expect.poll(sizeOfLetters).not.toBe(usual);
  await expect.poll(() => heightOf(page)).toBeGreaterThan(before);
  await page.keyboard.type(' of all');
  await page.keyboard.press('Tab');
  await expect.poll(sizeOfLetters).toBe(usual);
  await page.keyboard.press('Escape');
  await expect(bar(page).getByRole('button', { name: 'Text size: 26' })).toBeVisible();

  await bar(page).getByRole('button', { name: 'Same text size in all cells' }).click();

  await expect.poll(() => heightOf(page)).toBe(before);
  await expect(bar(page).getByRole('button', { name: 'Same text size in all cells' })).toBeHidden();
});

test('OBJ-08 AK7: with a column in bold should leave out its head, begin empty cells so and be one step', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Table'));
  await write(page, 'Head', 'Day', 'Place', 'Wood');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Choose a column' }).click();
  await textStyle(page).click();
  const bold = page.getByRole('button', { name: 'Bold', exact: true });
  await expect(bold).toHaveAttribute('aria-pressed', 'false');
  await expectAccessible(page, true);

  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await bar(page).getByRole('button', { name: 'Back to the whole table' }).click();

  const { x, y } = await settledCenterOf(table(page));
  const { width = 0, height = 0 } = (await table(page).boundingBox()) ?? {};
  const strong = field(page).locator('strong');
  await page.mouse.dblclick(x - width / 3, y);
  await expect(strong).toHaveText('Wood');
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(x - width / 3, y + height / 3);
  await page.keyboard.type('Glue');
  await expect(strong).toHaveText('Glue');
  await page.keyboard.press('Escape');
  await page.mouse.dblclick(x - width / 3, y - height / 3);
  await expect(field(page)).toHaveText('Head');
  await expect(strong).toHaveCount(0);
  await page.keyboard.press('Escape');

  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.click();
  await undo.click();
  await page.mouse.dblclick(x - width / 3, y);
  await expect(field(page)).toHaveText('Wood');
  await expect(strong).toHaveCount(0);
});

test('OBJ-08 AK6: with cells of different sizes should export them as they are on the board', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Table'));
  await write(page, 'Large', 'Usual');
  await page.keyboard.press('Shift+Tab');
  await page.getByRole('button', { name: 'Text size: 26' }).click();
  await page.getByRole('button', { name: '64', exact: true }).click();
  await page.keyboard.press('Escape');
  await openExport(page);
  await dialogOf(page).getByRole('radio', { name: /SVG/ }).click();

  const { bytes } = await download(page);

  const sizes = Array.from(bytes.toString().matchAll(/font-size="([\d.]+)"/g), ([, size]) =>
    Number(size),
  );
  expect(new Set(sizes).size).toBe(2);
  expect(Math.max(...sizes) / Math.min(...sizes)).toBeCloseTo(64 / 26);
});
