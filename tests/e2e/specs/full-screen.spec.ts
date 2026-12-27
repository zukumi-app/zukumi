import { expect } from '@playwright/test';
import { inBoardMenu, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

if (needsServer) {
  test('BRD-08 AK3: with Escape in full screen should leave it and stay on the board', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Repair café'));
    await writeNotes(page, 'Bring tools');
    const isFull = () => page.evaluate(() => document.fullscreenElement !== null);
    await (await inBoardMenu(page, 'View')).click();
    await page.getByRole('menuitemcheckbox', { name: 'Full screen' }).click();
    await expect.poll(isFull).toBe(true);

    await page.keyboard.press('Escape');

    await expect.poll(isFull).toBe(false);
    await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible();
    await expect(objectOn(page, /Bring tools/)).toHaveCount(1);
  });
}
