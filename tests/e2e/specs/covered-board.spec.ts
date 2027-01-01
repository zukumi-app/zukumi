import { expect, type Locator, type Page } from '@playwright/test';
import { inBoardMenu, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, idOf, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, openPicker, pickerOf } from '../support/export.ts';

/** Goes once around the page with Tab and tells what took the focus behind the layer. */
async function reachedBehind(page: Page, layer: Locator): Promise<string[]> {
  const cover = await layer.elementHandle();
  const reached: string[] = [];
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press('Tab');
    const behind = await page.evaluate((over) => {
      const focused = document.activeElement;
      const isBehind =
        focused !== null &&
        focused !== document.body &&
        focused.closest('main') !== null &&
        focused.closest('header') === null &&
        !over.contains(focused);
      return isBehind ? focused.outerHTML.slice(0, 120) : null;
    }, cover);
    if (behind !== null) reached.push(behind);
  }
  return reached;
}

if (needsServer) {
  test('BAR-04: with an earlier version over the board should reach nothing behind it and lead back to its entry', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Covered'));
    await writeNotes(page, 'Wood');
    await (await inBoardMenu(page, 'Versions', { within: 'Versions and history' })).click();
    const versions = page.getByRole('complementary', { name: 'Versions' });
    await versions.getByRole('textbox', { name: 'Name of the version' }).fill('First');
    await versions.getByRole('button', { name: 'Save version' }).click();
    const entry = versions.getByRole('button', { name: /^First/ });
    await entry.press('Enter');
    const view = page.getByRole('dialog', { name: /^Version from/ });
    await expect(view).toBeFocused();

    expect(await reachedBehind(page, view)).toEqual([]);

    await view.getByRole('button', { name: 'Back to the board' }).press('Enter');
    await expect(view).toHaveCount(0);
    await expect(entry).toBeFocused();
  });

  test('BAR-04, SVE-05 AK4: with an area to be drawn should reach nothing behind it, and everything again afterwards', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Covered'));
    await writeNotes(page, 'Wood');
    await openPicker(page);

    expect(await reachedBehind(page, pickerOf(page))).toEqual([]);

    await pickerOf(page).press('Escape');
    await expect(dialogOf(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialogOf(page)).toHaveCount(0);
    await expect(page.locator('main [inert]')).toHaveCount(0);
  });

  test('BAR-04, ZUG-05: with the access taken away should reach nothing behind the message', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Covered', aylin);
    const page = await openBoardPage(aylin, board);
    await writeNotes(page, 'Wood');
    await mira.request.delete(`/api/boards/${board}/access/${await idOf(aylin)}`, {
      headers: { origin: baseURL ?? '' },
    });
    const message = page.getByRole('alertdialog');
    await expect(message).toBeFocused();

    expect(await reachedBehind(page, message)).toEqual([]);
  });
}
