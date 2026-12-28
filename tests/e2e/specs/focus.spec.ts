import { expect, type Page } from '@playwright/test';
import { loseNote, objectOn, openBoardPage, openBoardSettings, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** Whether the focus lies on the board or one of its objects. */
function isOnBoard(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.activeElement?.closest('[data-area="canvas"]') instanceof HTMLElement,
  );
}

if (needsServer) {
  test('BAR-04 AK3: with the context menu closed should return the focus to the object', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
    await writeNotes(page, 'One', 'Two');
    await expect(objectOn(page, 'Note, Straw: Two')).toBeFocused();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menu')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Two')).toBeFocused();
  });

  test('BAR-04 AK3: with the last object deleted in the menu should keep the focus on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Shift+F10');

    await page.getByRole('menuitem', { name: 'Delete' }).press('Enter');

    await expect(objectOn(page, 'Note, Straw: Two')).toHaveCount(0);
    await expect.poll(() => isOnBoard(page)).toBe(true);
  });

  test('BAR-04 AK3: with the dialog for moving closed should return the focus to the object', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Move to …' }).press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: Two')).toBeFocused();
  });

  test('BAR-04 AK3: with the list of shortcuts closed should return the focus to the object', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
    await writeNotes(page, 'One');
    await expect(objectOn(page, 'Note, Straw: One')).toBeFocused();
    await page.keyboard.press('?');
    await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(objectOn(page, 'Note, Straw: One')).toBeFocused();
  });

  test('BAR-04 AK3: with a dialog from the menu of the board closed should return the focus to it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
    const opened = await openBoardSettings(page);

    await page.keyboard.press('Escape');

    await expect(opened).toHaveCount(0);
    await expect(
      page.getByRole('banner').getByRole('button', { name: 'More', exact: true }),
    ).toBeFocused();
  });

  for (const [dialog, button] of [
    ['Share “Focus”', 'Share Focus'],
    ['', /settings/],
  ] as const) {
    test(`BAR-04 AK3: with ${dialog === '' ? 'the person menu' : dialog} closed should return the focus to its button`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
      const opener = page.getByRole('banner').getByRole('button', { name: button });
      await opener.click();
      const opened = page.getByRole('dialog', dialog === '' ? {} : { name: dialog });
      await expect(opened).toBeVisible();

      await page.keyboard.press('Escape');

      await expect(opened).toHaveCount(0);
      await expect(opener).toBeFocused();
    });
  }

  test('BAR-04 AK3: with the zoom menu used by keyboard should return the focus to its button', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Focus'));
    await page.getByRole('button', { name: /^Zoom 100%/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: /^Zoom in/ })).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: '100%' })).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('menu')).toHaveCount(0);

    await expect(page.getByRole('button', { name: /^Zoom 100%/ })).toBeFocused();
  });

  test('BAR-04 AK3: with the area for unsaved texts closed should return the focus to its button', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const aylin = await signIn('aylin');
    const board = await createBoard(mira, baseURL, 'Focus', aylin);
    const page = await openBoardPage(mira, board);
    await loseNote(page, await openBoardPage(aylin, board), 'Important');
    const opener = page.getByRole('button', { name: 'Something was not saved' });
    await opener.click();
    await expect(page.getByRole('dialog')).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}
