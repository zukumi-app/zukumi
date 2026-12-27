import { expect, type Page } from '@playwright/test';
import { inBoardMenu, openBoardPage, writeNotes } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

function zoomMenu(page: Page) {
  return page.getByRole('button', { name: /^Zoom \d+%/ });
}

async function choose(page: Page, item: string): Promise<void> {
  await zoomMenu(page).click();
  await page.getByRole('menuitem', { name: item }).click();
}

if (needsServer) {
  test('ZFL-02 AK6, AK4: with a start view should open there for whoever comes for the first time', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Tool wall', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'Label shelves');
    await choose(page, '100%');
    await choose(page, 'Zoom in');
    await expect(zoomMenu(page)).toHaveText('135%');

    await choose(page, 'Set as start view');

    await expect(page.getByText('now starts here')).toBeVisible();
    await expect(zoomMenu(await openBoardPage(jonas, board))).toHaveText('135%');
  });

  test('ZFL-02 AK6: with the start view set in the menu of the board should offer to remove it there', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await (await inBoardMenu(page, 'Set as start view', { within: 'View' })).click();
    await expect(page.getByText('now starts here')).toBeVisible();

    await (await inBoardMenu(page, 'Remove start view', { within: 'View' })).click();

    await expect(page.getByText('sees all of it again')).toBeVisible();
  });

  test('ZFL-02 AK6: with a start view set should offer to remove it and to undo that', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tool wall'));
    await writeNotes(page, 'Label shelves');
    await choose(page, 'Set as start view');
    await expect(page.getByText('now starts here')).toBeVisible();
    await choose(page, 'Remove start view');
    await expect(page.getByText('sees all of it again')).toBeVisible();

    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();

    await zoomMenu(page).click();
    await expect(page.getByRole('menuitem', { name: 'Remove start view' })).toBeVisible();
  });
}
