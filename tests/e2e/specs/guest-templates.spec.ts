import { expect } from '@playwright/test';
import { createBoard, openPage, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { createLink, join } from '../support/guests.ts';

if (needsServer) {
  test('BRD-06 AK1, AK2: with a guest who may edit should offer the templates and add the chosen one', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const guest = await join(await openBrowser(), await createLink(mira, baseURL, board));
    await guest.getByRole('button', { name: 'Choose a template' }).click();
    const templates = guest.getByRole('dialog', { name: 'Templates' });
    await templates.getByRole('listitem').getByRole('button', { name: 'SWOT analysis' }).click();
    await expect(templates.getByRole('alert')).toHaveCount(0);

    await templates.getByRole('button', { name: 'Use template' }).click();

    await expect(guest.getByText('“SWOT analysis” is now on the board.')).toBeVisible();
    const page = await openPage(mira, `/boards/${board}`);
    await expect(page.getByRole('group', { name: /Analysis/ }).first()).toBeAttached();
  });

  test('BRD-06 AK1: with a guest who may only view should offer no templates', async ({
    signIn,
    openBrowser,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Tool wall');
    const link = await createLink(mira, baseURL, board, 'view');
    const guest = await join(await openBrowser(), link, 'View');
    await expect(guest.getByRole('button', { name: 'Choose a template' })).toHaveCount(0);
    await guest.keyboard.press('ControlOrMeta+k');
    const commands = guest.getByRole('dialog', { name: 'Commands' });

    await commands.getByRole('combobox').fill('insert a template');

    await expect(commands.getByRole('status')).toHaveText('Nothing found');
  });
}
