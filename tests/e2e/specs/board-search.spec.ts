import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  inBoardMenu,
  objectOn,
  openBoardPage,
  outOfReach,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';

const panel = (page: Page): Locator => page.getByRole('search', { name: 'Search this board' });
const field = (page: Page): Locator => panel(page).getByRole('searchbox');
const status = (page: Page): Locator => panel(page).getByRole('status');

/** Whether the object lies in view, with the panel beside it. */
async function isInTheOpen(page: Page, name: string): Promise<boolean> {
  const [object, bar] = await Promise.all([
    objectOn(page, name).boundingBox(),
    panel(page).boundingBox(),
  ]);
  const size = page.viewportSize();
  if (object === null || bar === null || size === null) return false;
  const isOnPage =
    object.x >= 0 &&
    object.y >= 0 &&
    object.x + object.width <= size.width &&
    object.y + object.height <= size.height;
  const isBeside =
    object.x + object.width <= bar.x ||
    bar.x + bar.width <= object.x ||
    object.y + object.height <= bar.y ||
    bar.y + bar.height <= object.y;
  return isOnPage && isBeside;
}

test.describe('search on the board', () => {
  test('SVE-01: with the button in the header clicked twice should open the search and close it again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Search'));
    const button = page.getByRole('banner').getByRole('button', { name: 'Search this board' });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.click();
    await expect(field(page)).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'true');

    await button.click();

    await expect(panel(page)).toHaveCount(0);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  for (const { name, bar, role } of [
    { name: 'List', bar: 'banner', role: 'complementary' },
    { name: 'Frames', bar: 'toolbar', role: 'region' },
  ] as const) {
    test(`SVE-01: with the search over the open panel "${name}" should show the panel at its button`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Below'));
      await writeNotes(page, 'Glue');
      const button = page.getByRole(bar).getByRole('button', { name, exact: true });
      const below = page.getByRole(role, { name, exact: true });
      await button.click();
      await expect(below).toBeVisible();
      await page.getByRole('banner').getByRole('button', { name: 'Search this board' }).click();
      await expect(panel(page)).toBeVisible();
      await expect(below).toHaveCount(0);

      await button.click();

      await expect(below).toBeVisible();
      await expect(panel(page)).toHaveCount(0);
    });
  }

  test('SVE-01 AK2: with the keyboard should go from one hit to the next and select the last one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Search'));
    await writeNotes(page, 'Till closed', 'Glue', 'Second till');

    await page.keyboard.press('ControlOrMeta+f');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('TILL');
    await expect(status(page)).toContainText('Result 1 of 2');
    await expect(status(page)).toContainText('Till closed');
    await expectAccessible(page);
    await page.keyboard.press('Enter');
    await expect(status(page)).toContainText('Result 2 of 2');
    await expect.poll(() => isInTheOpen(page, 'Note, Straw: Second till')).toBe(true);
    await page.keyboard.press('Escape');

    await expect(panel(page)).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Second till')).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  test('SVE-01 AK2: with the arrow keys should go forth and back through the hits', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Arrows'));
    await writeNotes(page, 'Till closed', 'Glue', 'Second till');
    await page.keyboard.press('ControlOrMeta+f');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type('till');
    await expect(status(page)).toContainText('Result 1 of 2');

    await page.keyboard.press('ArrowDown');

    await expect(status(page)).toContainText('Result 2 of 2');
    await expect.poll(() => isInTheOpen(page, 'Note, Straw: Second till')).toBe(true);
    await page.keyboard.press('ArrowUp');
    await expect(status(page)).toContainText('Result 1 of 2');
  });

  test('SVE-01 AK4, AK5: with a filter alone should find objects and select all of them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Filter'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('r');
    await page.mouse.click(300, 600);
    await page.keyboard.press('Escape');

    await page.getByRole('banner').getByRole('button', { name: 'Search this board' }).click();
    await panel(page).getByRole('button', { name: 'Filters' }).click();
    await expect(panel(page).getByRole('group')).toHaveCount(2);
    await panel(page).getByRole('button', { name: 'Note', exact: true }).click();
    await expect(status(page)).toContainText('Result 1 of 2');
    await expectAccessible(page);
    await panel(page).getByRole('button', { name: 'Select all results' }).click();

    await expect(panel(page)).toHaveCount(0);
    await expect(page.locator('[role="group"][aria-current="true"]')).toHaveCount(2);
  });

  test('SVE-01 AK3: with a word replaced everywhere should save it and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Replace'));
    await writeNotes(page, 'Till closed', 'Glue', 'Second till');
    await page.keyboard.press('ControlOrMeta+f');
    await page.keyboard.type('till');
    await expect(status(page)).toContainText('Result 1 of 2');

    await panel(page).getByRole('button', { name: 'Replace', exact: true }).click();
    await panel(page).getByRole('textbox', { name: 'Replace with' }).fill('Desk');
    await expectAccessible(page);
    await panel(page).getByRole('button', { name: 'Replace all (2)' }).click();
    await expect(objectOn(page, 'Note, Straw: Desk closed')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Second Desk')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).last().click();

    await expect(status(page)).toContainText('Result 1 of 2');
    await expect(objectOn(page, 'Note, Straw: Till closed')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Second till')).toBeVisible();
  });

  test('ZFL-13 AK4: with no version of before should replace nothing, say why and offer to try again', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Not secured'));
    await writeNotes(page, 'Till closed', 'Second till');
    await page.keyboard.press('ControlOrMeta+f');
    await page.keyboard.type('till');
    await panel(page).getByRole('button', { name: 'Replace', exact: true }).click();
    await panel(page).getByRole('textbox', { name: 'Replace with' }).fill('Desk');
    await page.route('**/api/boards/*/versions', (route) => route.abort());
    await panel(page).getByRole('button', { name: 'Replace all (2)' }).click();
    await expect(page.getByText(/^Nothing was replaced\./)).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Till closed')).toBeVisible();
    await page.unroute('**/api/boards/*/versions');

    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(objectOn(page, 'Note, Straw: Desk closed')).toBeVisible();
    await expect(objectOn(page, 'Note, Straw: Second Desk')).toBeVisible();
  });

  test('SVE-01 AK2: with a text open for writing should save it and open the search', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Writing'));
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Glue');

    await page.keyboard.press('ControlOrMeta+f');
    await page.keyboard.type('glue');

    await expect(status(page)).toContainText('Result 1 of 1');
    await expect(writingField(page)).toHaveCount(0);
  });

  test('SVE-01 AK2: with a page of 390 px should show the hit above the panel', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Narrow'));
    await writeNotes(page, 'Till closed', 'Glue', 'Second till');
    await page.setViewportSize({ width: 390, height: 844 });

    await (await inBoardMenu(page, 'Search this board')).click();
    await field(page).fill('till');
    await panel(page).getByRole('button', { name: 'Next result' }).click();
    await expect(status(page)).toContainText('Result 2 of 2');

    await expect.poll(() => isInTheOpen(page, 'Note, Straw: Second till')).toBe(true);
    expect(await outOfReach(panel(page))).toEqual([]);
    expect(await overflow(page)).toBe(0);
  });

  test('SVE-01 AK2: with a person who may only read should search as well', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Reading');
    await giveRight(mira, baseURL, board, await idOf(jonas), 'view');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Glue');
    const reader = await jonas.newPage();
    await reader.goto(`/boards/${board}`);
    await clickObject(reader, 'Note, Straw: Glue');

    await reader.keyboard.press('ControlOrMeta+f');
    await reader.keyboard.type('glue');

    await expect(status(reader)).toContainText('Result 1 of 1');
  });
});
