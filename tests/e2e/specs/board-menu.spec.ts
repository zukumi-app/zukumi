import { expect, type Page } from '@playwright/test';
import {
  centerOf,
  inBoardMenu,
  objectOn,
  openBoardPage,
  showBoard,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible, overflow } from '../fixtures.ts';
import { ownPreferences } from '../preferences.ts';
import { createBoard, giveRight, idOf, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const nameOf = (page: Page) => page.getByLabel('Name of the board');
const today = () =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format();

if (needsServer) {
  test('BRD-08 AK1, BAR-02 AK1: with the keyboard only should reach an entry of a submenu', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));
    await writeNotes(page, 'Bring tools');
    const more = page.getByRole('banner').getByRole('button', { name: 'More', exact: true });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Board', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menuitem', { name: 'New board' })).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: 'Board settings' })).toBeFocused();

    await page.keyboard.press('Enter');

    await expect(page.getByRole('dialog', { name: 'Board settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
  });

  test('SPR-06 AK3: with Arabic should open a submenu with the arrow that points to the left', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await mira.newPage();
    await ownPreferences(page, { language: 'ar' });
    await page.goto(`/boards/${await createBoard(mira, baseURL, 'Repair café')}`);
    await expect(page.locator('[contenteditable=true]')).toBeFocused();
    await page.keyboard.press('Escape');
    await page.getByRole('banner').locator('[aria-haspopup=menu]').focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toHaveAttribute('dir', 'rtl');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(menu).toHaveCount(1);
    await page.keyboard.press('ArrowLeft');

    await expect(menu).toHaveCount(2);
    await expect(menu.last().getByRole('menuitem').first()).toBeFocused();
  });

  test('BRD-08 AK1: with a submenu chosen by click should stay open wherever the pointer goes', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Steady'));
    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
    const group = (name: string) => page.getByRole('menuitem', { name, exact: true });
    await group('Board').click();
    const entry = page.getByRole('menuitem', { name: 'Board settings' });
    await expect(entry).toBeVisible();

    // Each of these is a single leap, across other groups and off the menu.
    for (const place of [
      await centerOf(group('View')),
      { x: 300, y: 400 },
      await centerOf(entry),
    ]) {
      await page.mouse.move(place.x, place.y);
      await expect(entry).toBeVisible();
    }

    await group('View').click();
    await expect(entry).toHaveCount(0);
    await expect(page.getByRole('menuitemcheckbox', { name: 'Full screen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('BRD-08 AK1: with a submenu that opened below the pointer should close it on the way to another', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Passing'));
    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
    const group = (name: string) => page.getByRole('menuitem', { name, exact: true });
    await group('Board').hover();
    const entry = page.getByRole('menuitem', { name: 'Board settings' });
    await expect(entry).toBeVisible();

    await group('View').hover();

    await expect(entry).toHaveCount(0);
    await expect(page.getByRole('menuitemcheckbox', { name: 'Full screen' })).toBeVisible();
  });

  test('BRD-08 AK1, BAR-01 AK1: with 390 pixels should show a submenu within the page, large enough for fingers', async ({
    browser,
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Phone');
    const phone = await browser.newContext({
      ...(baseURL !== undefined && { baseURL }),
      hasTouch: true,
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).tap();

    await page.getByRole('menuitem', { name: 'Board', exact: true }).tap();

    await expect(page.getByRole('menuitem', { name: 'Board settings' })).toBeInViewport({
      ratio: 1,
    });
    expect(await tooSmall(page, 44)).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await expectAccessible(page, true);
    await phone.close();
  });

  test('BRD-08 AK1, BRD-02 AK2: with "New board" should open an empty one', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Repair café');
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Bring tools');
    await expect(objectOn(page, /Bring tools/)).toHaveCount(1);

    await (await inBoardMenu(page, 'New board', { within: 'Board' })).click();

    await expect(nameOf(page)).toHaveValue('Untitled board');
    await expect(page).not.toHaveURL(new RegExp(board));
    await expect(page.getByRole('button', { name: 'Choose a template' })).toBeVisible();
    await expect(objectOn(page, /Bring tools/)).toHaveCount(0);
  });

  test('BRD-08 AK1, BRD-04 AK1: with the board duplicated should offer to open the copy', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Repair café');
    const page = await openBoardPage(mira, board);
    await (await inBoardMenu(page, 'Duplicate', { within: 'Board' })).click();
    await page.getByRole('button', { name: 'Create copy' }).click();
    await expect(page.getByText('“Copy of Repair café” is ready.')).toBeVisible();

    await page.getByRole('button', { name: 'Open', exact: true }).click();

    await expect(nameOf(page)).toHaveValue('Copy of Repair café');
  });

  test('BRD-08 AK1: with a favourite from the menu should offer to take it back and show it in the overview', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const name = `Repair café ${crypto.randomUUID().slice(0, 8)}`;
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, name));

    await (await inBoardMenu(page, 'Add to favourites', { within: 'Board' })).click();

    await expect(page.getByText('one of your favourites now')).toBeVisible();
    await expect(
      await inBoardMenu(page, 'Remove from favourites', { within: 'Board' }),
    ).toBeVisible();
    const overview = await openPage(mira, '/');
    await expect(
      overview.getByRole('button', { name: `Add ${name} to favourites`, pressed: true }).first(),
    ).toBeVisible();
  });

  test('BRD-08 AK1: with a favourite on a slow server should show it at once and take it back if it fails', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));
    const { promise: isWanted, resolve: letCome } = Promise.withResolvers<undefined>();
    await page.route('**/favorite', async (route) => {
      await isWanted;
      await route.abort();
    });
    await (await inBoardMenu(page, 'Add to favourites', { within: 'Board' })).click();

    await expect(
      await inBoardMenu(page, 'Remove from favourites', { within: 'Board' }),
    ).toBeVisible();
    await expect(page.getByText('one of your favourites now')).toHaveCount(0);

    letCome(undefined);
    await expect(page.getByRole('menuitem', { name: 'Add to favourites' })).toBeVisible();
  });

  test('BRD-08 AK2: with the details open should tell what is known about the board, but nobody who worked on it', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Repair café');
    await writeNotes(await openBoardPage(mira, board), 'Bring tools', 'Bake cake');
    await giveRight(mira, { baseURL, board, person: await idOf(emil), right: 'view' });
    const page = await openPage(emil, `/boards/${board}`);

    await (await inBoardMenu(page, 'Details', { within: 'Board' })).click();

    const details = page.getByRole('dialog', { name: 'Details of “Repair café”' });
    await expect(details.getByRole('definition')).toHaveText([
      'Mira Sandhoff',
      'Shared by Mira Sandhoff',
      '2',
      today(),
      today(),
    ]);
    await expect(details.getByRole('term')).toHaveText([
      'Owner',
      'Place',
      'Objects',
      'Created on',
      'Last changed on',
    ]);
    await expectAccessible(page);
  });

  test('PER-05 AK2: with the grid switched on in the menu should still be on after a reload', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Repair café');
    const page = await mira.newPage();
    await ownPreferences(page);
    await showBoard(page, board);
    const view = page.getByRole('menuitem', { name: 'View', exact: true });
    const grid = page.getByRole('menuitemcheckbox', { name: 'Snap to the grid' });
    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
    await view.click();
    await expect(grid).not.toBeChecked();

    await grid.click();
    await page.reload();

    await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
    await view.click();
    await expect(grid).toBeChecked();
  });

  test('with a touch screen should open the search for commands from the menu', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Repair café');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);

    await (await inBoardMenu(page, 'Search for a command')).tap();

    await expect(page.getByRole('combobox', { name: 'Search for a command' })).toBeFocused();
    await phone.close();
  });

  test('BRD-08 AK3: with the full screen chosen in the menu should keep the tools and leave it the same way', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));
    const isFull = () => page.evaluate(() => document.fullscreenElement !== null);
    const choose = async () => {
      await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('menuitem', { name: 'View', exact: true }).click();
      const entry = page.getByRole('menuitemcheckbox', { name: 'Full screen' });
      await entry.click();
    };
    await choose();
    await expect.poll(isFull).toBe(true);
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();

    await choose();

    await expect.poll(isFull).toBe(false);
  });

  test('BRD-08 AK1: with "My settings" should open the settings above the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));

    await (await inBoardMenu(page, 'My settings')).click();

    await expect(page.getByRole('dialog', { name: 'My settings' })).toBeVisible();
  });
}
