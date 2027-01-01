import { expect, type Locator, type Page } from '@playwright/test';
import {
  askWhoTakesCare,
  chooseWithin,
  clickObject,
  objectOn,
  openBoardPage,
  settledCenterOf,
  writeNotes,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

/** The row of figures to choose from. */
const row = (page: Page): Locator => page.getByRole('dialog', { name: 'Assigned to' });

if (needsServer) {
  test('OBJ-09 AK6: with the button beside a selected note should assign it without the menu', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Button'));
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Assign to …' })
      .click();
    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).click();

    await expect(objectOn(page, /assigned to Mira Sandhoff/)).toBeVisible();
    await expectAccessible(page, true);
  });

  test('OBJ-09 AK6: with the button beside a note should open a small panel at it that leaves the note in view', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Small'));
    await page.setViewportSize({ width: 1280, height: 900 });
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);
    const button = page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Assign to …' });

    await button.click();

    const [panel, asked] = [await row(page).boundingBox(), await button.boundingBox()];
    if (panel === null || asked === null) throw new Error('The panel is not visible');
    expect(panel.width).toBeLessThanOrEqual(280);
    expect(panel.y + panel.height).toBeLessThanOrEqual(asked.y);
    expect(asked.y - panel.y - panel.height).toBeLessThan(30);
    expect(panel.x).toBeLessThan(asked.x + asked.width);
    expect(panel.x + panel.width).toBeGreaterThan(asked.x);

    // Without the note in view there is no button either, so the panel goes with it.
    await page.mouse.move(100, 500);
    await page.mouse.wheel(0, 3000);

    await expect(objectOn(page, /: Paint\b/)).not.toBeInViewport();
    await expect(row(page)).toHaveCount(0);
  });

  test('OBJ-09 AK6: with a name typed as a label should offer to assign the note instead', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'By name'));
    await writeNotes(page, 'Paint');
    await clickObject(page, /: Paint\b/);
    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'Labels' })
      .click();
    await page.getByRole('textbox', { name: 'New label' }).fill('mira');

    await page.getByRole('button', { name: 'Assign to Mira Sandhoff' }).click();

    await expect(objectOn(page, /assigned to Mira Sandhoff/)).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'New label' })).toHaveValue('');
  });

  test('OBJ-09 AK3: with several notes selected should assign them from the menu in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Several'));
    await writeNotes(page, 'Paint', 'Brush');
    await page.keyboard.press('ControlOrMeta+a');
    await askWhoTakesCare(page);

    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).click();

    const mine = objectOn(page, /assigned to Mira Sandhoff/);
    await expect(mine).toHaveCount(2);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(mine).toHaveCount(0);
  });

  test('OBJ-09 AK3: with only some notes assigned should say so and let a click on nobody free all', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Mixed'));
    await writeNotes(page, 'Paint', 'Brush');
    await clickObject(page, /: Paint\b/);
    await page.keyboard.press('ControlOrMeta+Shift+m');
    await expect(objectOn(page, /assigned to/)).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+a');
    await askWhoTakesCare(page);
    await expect(row(page).getByText('Mixed')).toBeVisible();

    await row(page).getByRole('button', { name: 'Nobody' }).click();

    await expect(objectOn(page, /assigned to/)).toHaveCount(0);
  });

  test('OBJ-09 AK3: with assigning turned on should offer it in the menu as well', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Menu'));
    await writeNotes(page, 'Paint');
    const { x, y } = await settledCenterOf(objectOn(page, /: Paint\b/));

    await page.mouse.click(x, y, { button: 'right' });

    const entry = page.getByRole('menuitem', { name: 'Assigned to', exact: true });
    await expect(entry).toBeVisible();
    await expect(
      page
        .getByRole('toolbar', { name: 'Selected objects' })
        .getByRole('button', { name: 'Delete' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assigned to' })).toHaveCount(0);
    await chooseWithin(page, 'Assigned to', 'Assign to …');
    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).click();
    await expect(objectOn(page, /assigned to Mira Sandhoff/)).toBeVisible();
  });

  test('OBJ-09 AK3: with a touch screen should assign from the menu behind "More"', async ({
    signIn,
    baseURL,
    browser,
  }) => {
    const mira = await signIn('mira');
    const board = await createBoard(mira, baseURL, 'Fingers');
    await writeNotes(await openBoardPage(mira, board), 'Paint');
    const phone = await browser.newContext({
      baseURL: baseURL ?? '',
      hasTouch: true,
      locale: 'en-GB',
      storageState: await mira.storageState(),
      viewport: { width: 390, height: 844 },
    });
    const page = await openBoardPage(phone, board);
    const { x, y } = await settledCenterOf(objectOn(page, /: Paint\b/));
    await page.touchscreen.tap(x, y);

    await page
      .getByRole('toolbar', { name: 'Selected objects' })
      .getByRole('button', { name: 'More', exact: true })
      .tap();
    const entry = page.getByRole('menuitem', { name: 'Assigned to', exact: true });
    // A tap by the test tool leaves Firefox no time between focus and click, unlike a finger.
    await entry.focus();
    await entry.tap();
    await page.getByRole('menuitem', { name: 'Assign to …' }).tap();
    await row(page).getByRole('button', { name: 'Me, Mira Sandhoff' }).tap();

    await expect(objectOn(page, /assigned to Mira Sandhoff/)).toBeVisible();
    await phone.close();
  });

  test('WRK-09 AK6, AK7: with the keyboard alone should assign a note and take it back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Keys'));
    await writeNotes(page, 'Paint');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Assigned to', exact: true }).press('Enter');
    await page.getByRole('menuitem', { name: 'Assign to …' }).focus();
    await page.keyboard.press('Enter');
    await expect(row(page).getByRole('button', { name: 'Me, Mira Sandhoff' })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(objectOn(page, /assigned to Mira Sandhoff/)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+Shift+m');

    await expect(objectOn(page, /assigned to/)).toHaveCount(0);
  });
}
