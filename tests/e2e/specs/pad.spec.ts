import { expect, type Page } from '@playwright/test';
import {
  objectOn,
  openBoardPage,
  settledCenterOf,
  showUnitsAsPixels,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selected objects' });
const pads = (page: Page) => objectOn(page, /^Note pad/);

/** Puts a pad on a board with one note. It is selected afterwards. */
async function insertPad(page: Page): Promise<void> {
  await writeNotes(page, 'One');
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('button', { name: 'Note pad' }).click();
  await expect(pads(page)).toHaveCount(1);
  await expect(bar(page).getByRole('button', { name: 'Peel off a note' })).toBeVisible();
}

if (needsServer) {
  test('NOT-09 AK1: with a drag on a pad should take a note off, ready to write in', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Pad'));
    await insertPad(page);
    await expect(page.getByText('Drag notes off the pad')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: /^Fill|colour/i })).toHaveCount(1);
    await expectAccessible(page);
    const { x, y } = await settledCenterOf(pads(page));
    await page.keyboard.press('Escape');

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 150, { steps: 5 });
    await page.mouse.move(x, y + 260, { steps: 5 });
    await page.mouse.up();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Bread');
    await page.keyboard.press('Escape');

    await expect(objectOn(page, 'Note, Straw: Bread')).toHaveCount(1);
    await expect(pads(page)).toHaveCount(1);
  });

  test('NOT-09 AK1, AK3: with a limit should give notes on request until it is reached', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Limit'));
    await insertPad(page);
    // Otherwise the bar of the note lies over the middle of the pad.
    await showUnitsAsPixels(page);
    await bar(page).getByRole('button', { name: 'Notes for each person' }).click();
    await page.getByRole('combobox', { name: 'Notes for each person' }).click();
    await page.getByRole('option', { name: '1 note each' }).click();
    await expect(page.getByText('You can take 1 more note.')).toBeVisible();
    await expectAccessible(page, true);
    await page.keyboard.press('Escape');

    await bar(page).getByRole('button', { name: 'Peel off a note' }).click();
    await expect(writingField(page)).toBeFocused();
    await page.keyboard.type('Milk');
    await page.keyboard.press('Escape');
    const { x, y } = await settledCenterOf(pads(page));
    await page.mouse.click(x, y);

    await expect(objectOn(page, 'Note, Straw: Milk')).toHaveCount(1);
    await expect(bar(page).getByRole('button', { name: 'Peel off a note' })).toBeDisabled();
  });

  test('NOT-09 AK4: with a pad for everybody here should give each person one with their name', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Personal pads', jonas);
    const page = await openBoardPage(mira, board);
    await insertPad(page);
    const other = await openBoardPage(jonas, board);
    await expect(pads(other)).toHaveCount(1);
    // The board is there before others hear that somebody has come.
    await expect(page.getByRole('button', { name: '2 people here, show all' })).toBeVisible();

    await bar(page).getByRole('button', { name: 'Notes for each person' }).click();
    await page.getByRole('button', { name: 'A pad for each person here' }).click();

    await expect(pads(page)).toHaveCount(3);
    await expect(pads(other)).toHaveCount(3);
    await expect(
      other
        .getByText(/^Jonas/)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
  });
}
