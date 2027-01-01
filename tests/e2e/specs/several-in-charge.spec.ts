import { expect, type Page } from '@playwright/test';
import {
  askWhoTakesCare,
  clickObject,
  objectOn,
  openBoardPage,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const choice = (page: Page, name: string, pressed: boolean) =>
  page.getByRole('dialog', { name: 'Assigned to' }).getByRole('button', { name, pressed });

if (needsServer) {
  test('WRK-09 AK7: with two people chosen one after the other should keep both, and take only one of them off', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Several in charge', aylin);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Paint');
    const other = await openBoardPage(aylin, board);
    await clickObject(page, /: Paint/);
    await askWhoTakesCare(page);

    await choice(page, 'Me, Mira Sandhoff', false).click();
    await choice(page, 'Aylin Torun', false).click();

    await expect(objectOn(other, /assigned to Mira Sandhoff, Aylin Torun/)).toBeVisible();
    await expectAccessible(page, true);
    await choice(page, 'Me, Mira Sandhoff', true).click();
    await expect(objectOn(other, /assigned to Aylin Torun/)).toBeVisible();
  });
}
