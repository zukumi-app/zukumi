import { expect, type Locator, type Page } from '@playwright/test';
import {
  chooseWithin,
  clickObject,
  drawFrame,
  objectOn,
  openBoardPage,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const bar = (page: Page): Locator => page.getByRole('region', { name: 'Presentation' });
const place = (page: Page): Locator => bar(page).getByRole('status');
const aside = (page: Page): Locator => objectOn(page, /^Note, .*: Aside/);
const sign = (page: Page): Locator => page.getByRole('button', { name: /^Hidden from others: / });

async function start(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Workshop', exact: true }).click();
  await host.getByRole('button', { name: 'Start presentation' }).click();
  await expect(place(host)).toHaveText('Slide 1 of 1: Only');
}

if (needsServer) {
  test('WRK-11 AK1, WRK-13 AK1: with the slide deleted by somebody else should not show the presenter what is hidden', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, aylin] = await Promise.all([signIn('mira'), signIn('aylin')]);
    const board = await createBoard(mira, baseURL, 'Covered', aylin);
    const host = await openBoardPage(mira, board);
    await writeNotes(host, 'Aside');
    await drawFrame(host, { x: 200, y: 120, title: 'Only' });
    await host.keyboard.press('Escape');
    await clickObject(host, /Aside/);
    await host.keyboard.press('Shift+F10');
    await chooseWithin(host, 'More', 'Hide from others …');
    await host
      .getByRole('dialog', { name: /^Hide/ })
      .getByRole('button', { name: 'Hide', exact: true })
      .click();
    await expect(sign(host)).toBeVisible();
    const other = await openBoardPage(aylin, board);
    await expect(objectOn(other, 'Frame: Only')).toBeVisible();
    await start(host);
    await expect(sign(host)).toHaveCount(0);
    await bar(other).getByRole('button', { name: 'Stay here' }).click();

    // The key deletes what is selected, and the focus alone selects nothing.
    await objectOn(other, 'Frame: Only').focus();
    await other.keyboard.press('Space');
    await expect(other.getByRole('toolbar', { name: 'Selected objects' })).toBeVisible();
    await other.keyboard.press('Delete');

    await expect(place(host)).toHaveText('This slide has been deleted.');
    await expect(sign(host)).toHaveCount(0);
    await expect(aside(host)).toHaveCount(0);
  });

  test('WRK-11 AK5: with a slide covering what was selected should not delete it by a key', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const host = await openBoardPage(mira, await createBoard(mira, baseURL, 'Selected'));
    await writeNotes(host, 'Aside');
    await drawFrame(host, { x: 200, y: 120, title: 'Only' });
    await host.keyboard.press('Escape');
    await clickObject(host, /Aside/);
    await start(host);

    await host.keyboard.press('Delete');
    await bar(host).getByRole('button', { name: 'End presentation' }).click();

    await expect(aside(host)).toBeVisible();
  });

  test('WRK-11 AK5: with the full screen should not write a note by a key', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const host = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(host, 'Aside');
    await drawFrame(host, { x: 200, y: 120, title: 'Only' });
    await host.keyboard.press('Escape');
    await start(host);
    await bar(host).getByRole('button', { name: 'Full screen' }).click();
    await expect(host.getByRole('banner')).toBeHidden();

    await host.keyboard.press('n');
    await host.mouse.click(700, 400);
    await bar(host).getByRole('button', { name: 'Leave full screen' }).click();

    await expect(host.getByRole('banner')).toBeVisible();
    await expect(writingField(host)).toHaveCount(0);
    await expect(objectOn(host, /^Note, /)).toHaveCount(0);
  });
}
