import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, settledCenterOf } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const table = (page: Page): Locator => objectOn(page, /^Table/);
const field = (page: Page): Locator => page.getByRole('textbox', { name: /^Table/ });
const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
const inBar = (page: Page, name: string): Locator =>
  bar(page).getByRole('button', { name, exact: true });

async function insertTable(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(field(page)).toBeFocused();
}

test('OBJ-10: with a locked table should fill and style its cells, but keep its rows and its place', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Locked table'));
  await insertTable(page);
  await page.keyboard.press('Escape');
  await inBar(page, 'Lock').click();
  await expect(bar(page)).toContainText('Locked');
  await expect(inBar(page, 'First row is a header')).toHaveCount(0);
  const { x, y } = await settledCenterOf(table(page));
  const before = await table(page).boundingBox();

  await page.mouse.dblclick(x, y);
  await page.keyboard.type('Friday');
  await page.keyboard.press('Escape');
  await inBar(page, 'Choose a row').click();

  await expect(inBar(page, 'Unlock')).toBeVisible();
  await expect(inBar(page, 'Insert a row below')).toHaveCount(0);
  await expect(inBar(page, 'Height and place')).toHaveCount(0);
  await expect(inBar(page, 'Delete row')).toHaveCount(0);
  await expectAccessible(page);
  await inBar(page, 'Row below').click();
  await inBar(page, 'Text style').click();
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await page.keyboard.press('Escape');
  await inBar(page, 'Back to the whole table').click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 60, { steps: 4 });
  await page.mouse.up();

  await page.mouse.dblclick(x, y);
  await expect(field(page).locator('strong')).toHaveText('Friday');
  await page.keyboard.press('Escape');
  expect(await table(page).boundingBox()).toEqual(before);
});

test('OBJ-10: with the table locked by somebody else while writing should keep the field and the text', async ({
  signIn,
  baseURL,
}) => {
  const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
  const board = await createBoard(mira, baseURL, 'Locked meanwhile', jonas);
  const page = await openBoardPage(mira, board);
  await insertTable(page);
  await page.keyboard.type('Fri');
  const other = await openBoardPage(jonas, board);
  const { x, y } = await settledCenterOf(table(other));
  await other.mouse.click(x, y);

  await inBar(other, 'Lock').click();
  await expect(objectOn(page, /^Table.*Locked/)).toBeAttached();
  await page.keyboard.type('day');

  await expect(field(page)).toHaveText('Friday');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.mouse.dblclick(x, y);
  await expect(field(page)).toBeFocused();
});
