import { expect } from '@playwright/test';
import {
  centerOf,
  inBoardMenu,
  openBoardSettings,
  objectOn,
  openBoardPage,
  tooSmall,
  writeNotes,
} from '../board-page.ts';
import { overflow, selectOption } from '../fixtures.ts';
import { createBoard, giveRight, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

if (needsServer) {
  test('BAR-06 AK4: with high contrast should frame the chosen tool', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Contrast'));

    await page.emulateMedia({ forcedColors: 'active' });

    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveCSS(
      'outline-width',
      '2px',
    );
  });

  test('BAR-07 AK1: with every control of the board should be at least 24 px large', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Targets'));
    await writeNotes(page, 'One');
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();

    expect(await tooSmall(page, 24)).toEqual([]);
  });

  test('BAR-07 AK1: with a touch screen should offer controls of at least 44 px', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Targets');
    await writeNotes(await openBoardPage(mira, board), 'One');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      isMobile: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });

    const page = await openBoardPage(phone, board);

    expect(await tooSmall(page, 44)).toEqual([]);
    const { x, y } = await centerOf(objectOn(page, 'Note, Straw: One'));
    await page.touchscreen.tap(x, y);
    await expect(page.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    expect(await tooSmall(page, 44)).toEqual([]);
    await phone.close();
  });

  test('ZUG-12 AK3: with the right to share taken away should close the dialog with its people and links', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, emil] = await Promise.all([signIn('mira'), signIn('emil')]);
    const board = await createBoard(mira, baseURL, 'Shared');
    const person = await idOf(emil);
    await giveRight(mira, { baseURL, board, person, right: 'full' });
    const page = await openBoardPage(emil, board);
    await page.getByRole('banner').getByRole('button', { name: 'Share' }).click();
    const dialog = page.getByRole('dialog', { name: /Share/ });
    await expect(dialog.getByRole('heading', { name: 'Link', exact: true })).toBeVisible();

    await giveRight(mira, { baseURL, board, person, right: 'edit' });

    await expect(dialog).toHaveCount(0);
    await giveRight(mira, { baseURL, board, person, right: 'full' });
    await expect(page.getByRole('banner').getByRole('button', { name: 'Share' })).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });

  test('SPR-02 AK4, SPR-03 AK1: with two languages on one board should leave each person theirs', async ({
    signIn,
    baseURL,
  }) => {
    // Somebody with few boards, however many the other tests have left behind.
    const emil = await signIn('emil', 'de-DE');
    // Without any there is a note to write on instead of the button.
    await createBoard(emil, baseURL, 'First board');
    const start = await emil.newPage();
    await start.goto('/');
    await start.getByRole('button', { name: 'Neues Board' }).click();
    await expect(start).toHaveURL(/\/boards\//);
    const board = start.url().split('/').at(-1) ?? '';
    const aylin = await signIn('aylin');
    await giveRight(emil, { baseURL, board, person: await idOf(aylin), right: 'edit' });

    const page = await openBoardPage(aylin, board);
    await expect(start.getByRole('toolbar', { name: 'Werkzeuge' })).toBeVisible();

    const settings = await openBoardSettings(page);
    const german = { within: 'Board', menu: 'Mehr' };
    await (await inBoardMenu(start, 'Einstellungen des Boards', german)).click();
    await expect(settings.getByRole('definition').filter({ hasText: 'Deutsch' })).toHaveCount(1);
    await expect(start.getByRole('combobox', { name: 'Sprache des Boards' })).toHaveText('Deutsch');
  });

  test('SPR-03 AK4: with the language of the board changed should warn first and keep the text', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Language'));
    await writeNotes(page, 'Straßenbahnhaltestelle');

    const settings = await openBoardSettings(page);
    await expect(settings.getByText('Lines may break differently')).toBeVisible();

    await selectOption(page, 'Language of the board', 'Deutsch');

    await expect(settings.getByRole('combobox', { name: 'Language of the board' })).toHaveText(
      'Deutsch',
    );
    await page.keyboard.press('Escape');
    await expect(objectOn(page, 'Note, Straw: Straßenbahnhaltestelle')).toBeVisible();
  });

  test('SPR-06 AK3: with a script from right to left should mirror the page without overflowing', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira', 'ar');
    const board = await createBoard(mira, baseURL, 'Direction');
    const page = await mira.newPage();
    await page.goto(`/boards/${board}`);
    const header = page.getByRole('banner');
    await expect(header.getByRole('heading', { name: 'Direction' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('toolbar').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    const home = await header.locator('a[href="/"]').boundingBox();
    expect(home?.x).toBeGreaterThan((page.viewportSize()?.width ?? 0) / 2);
    expect(await overflow(page)).toBe(0);
  });

  test('SPR-06 AK4: with German active should use the same keys', async ({ signIn, baseURL }) => {
    const mira = await signIn('mira', 'de-DE');
    const board = await createBoard(mira, baseURL, 'Tasten');
    const page = await mira.newPage();
    await page.goto(`/boards/${board}`);
    await expect(page.getByRole('textbox', { name: /^Notiz/ })).toBeFocused();
    await page.keyboard.press('Escape');

    await page.keyboard.press('n');

    await expect(page.getByRole('button', { name: 'Notiz', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
}
