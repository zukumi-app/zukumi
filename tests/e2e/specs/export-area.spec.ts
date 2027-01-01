import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import {
  objectOn,
  openBoardPage,
  settledCenterOf,
  showUnitsAsPixels,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';
import { dialogOf, pickerOf, openExport, openPicker, partsOf, sizeOf } from '../support/export.ts';

/** Drags a box of this size in CSS pixels around the note, for a picture with a pixel for each unit. */
async function drawPictureArea(page: Page, width: number, height: number): Promise<void> {
  await openExport(page);
  await dialogOf(page).getByRole('radio', { name: 'Picture (PNG)' }).click();
  await dialogOf(page).getByRole('combobox', { name: 'Size' }).click();
  await page.getByRole('option', { name: /^1×/ }).click();
  await dialogOf(page).getByRole('radio', { name: 'Draw an area' }).click();
  await dialogOf(page).getByRole('button', { name: 'Draw an area' }).click();
  await expect(pickerOf(page)).toBeFocused();
  const { x, y } = await settledCenterOf(objectOn(page, 'Note, Straw: Holz'));
  await page.mouse.move(x - width / 2, y - height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.up();
}

if (needsServer) {
  test('SVE-05 AK4: with an area drawn should save exactly that part', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Area'));
    await writeNotes(page, 'Holz');
    await showUnitsAsPixels(page);
    await drawPictureArea(page, 120, 80);
    await expect(pickerOf(page).getByText('120 by 80')).toBeVisible();
    const saved = page.waitForEvent('download');

    await page.keyboard.press('Enter');

    const bytes = await readFile(await (await saved).path());
    expect(sizeOf(bytes)).toEqual({ width: 120, height: 80 });
    // Nothing but pixels, so nothing can tell what lies outside.
    expect(partsOf(bytes).filter((name) => /^(?:tEXt|zTXt|iTXt|eXIf)$/.test(name))).toEqual([]);
    expect(partsOf(bytes).at(-1)).toBe('IEND');
    await expect(dialogOf(page)).toHaveCount(0);
  });

  test('SVE-05 AK4: with an area that ends within a pixel should show the size of the file', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Within a pixel'));
    await writeNotes(page, 'Holz');
    // At the usual zoom of 0.65 this is 164.6 by 124.6.
    await drawPictureArea(page, 107, 81);
    await expect(pickerOf(page).getByText('164 by 124')).toBeVisible();
    const saved = page.waitForEvent('download');

    await page.keyboard.press('Enter');

    const bytes = await readFile(await (await saved).path());
    expect(sizeOf(bytes)).toEqual({ width: 164, height: 124 });
  });

  test('SVE-05 AK4: with the keyboard only should draw, change and give up an area', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'By key'));
    await writeNotes(page, 'Holz');
    await openExport(page);
    await dialogOf(page).getByRole('radio', { name: 'Draw an area' }).click();
    await dialogOf(page).getByRole('button', { name: 'Draw an area' }).press('Enter');
    await expect(pickerOf(page)).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press('Enter');
    const size = pickerOf(page).getByText(/^[\d,]+ by [\d,]+$/);
    const before = await size.textContent();

    await page.keyboard.press('Shift+ArrowRight');

    await expect(size).not.toHaveText(before ?? '');
    await page.keyboard.press('Escape');
    await expect(dialogOf(page).getByRole('radio', { name: 'Draw an area' })).toBeChecked();
  });

  test('SVE-05 AK4: with two taps and a handle pulled should draw an area without dragging it open', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Taps'));
    await writeNotes(page, 'Holz');
    await showUnitsAsPixels(page);
    const { x, y } = await settledCenterOf(objectOn(page, 'Note, Straw: Holz'));
    await openPicker(page);

    await page.mouse.click(x - 60, y - 40);
    await page.mouse.click(x + 60, y + 40);
    await expect(pickerOf(page).getByText('120 by 80')).toBeVisible();
    await page.mouse.move(x + 60, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y, { steps: 2 });
    await page.mouse.move(x + 100, y, { steps: 2 });
    await page.mouse.up();

    await expect(pickerOf(page).getByText('160 by 80')).toBeVisible();
  });

  test('SVE-05 AK4: with an arrow key should move the area and keep its size', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Move'));
    await writeNotes(page, 'Holz');
    await openPicker(page);
    await page.keyboard.press('Enter');
    const box = pickerOf(page).locator('.box');
    const before = await box.boundingBox();

    await page.keyboard.press('ArrowLeft');

    await expect
      .poll(async () => box.boundingBox())
      .toEqual({ ...before, x: (before?.x ?? 0) - 10 });
  });

  test('SVE-05 AK4, BAR-07 AK1: with a touch screen should offer large handles, and only the corners around a small area', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Area by finger');
    await writeNotes(await openBoardPage(mira, board), 'Holz');
    const tablet = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 1280, height: 800 },
    });
    const page = await openBoardPage(tablet, board);
    await openPicker(page);
    const box = pickerOf(page).locator('.box');
    const grips = box.locator('.grip').filter({ visible: true });
    await page.mouse.click(400, 200);
    await page.mouse.click(520, 320);
    await expect(grips).toHaveCount(8);

    await page.mouse.move(520 - 18, 260);
    await page.mouse.down();
    await page.mouse.move(580, 260, { steps: 2 });
    await page.mouse.up();

    await expect.poll(async () => Math.round((await box.boundingBox())?.width ?? 0)).toBe(180);
    await page.mouse.click(700, 200);
    await page.mouse.click(760, 320);
    await expect(grips).toHaveCount(6);
    await page.mouse.click(400, 400);
    await page.mouse.click(460, 460);
    await expect(grips).toHaveCount(4);
    await tablet.close();
  });
}
