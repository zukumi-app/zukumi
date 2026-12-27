import { expect, type Locator, type Page } from '@playwright/test';
import {
  centerOf,
  leaveFirstNote,
  objectOn,
  openBoardPage,
  writeNotes,
  writingField,
} from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const grip = (page: Page): Locator => page.getByRole('button', { name: 'Arrange as grid' });
const everything = (page: Page): Locator => page.getByRole('group', { name: /^(Ellipse|Note)/ });

async function placeEllipse(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.click(x, y);
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

/** Two untidy rows of two, all of them selected. */
async function selectUntidyShapes(page: Page): Promise<void> {
  await leaveFirstNote(page);
  await placeEllipse(page, 300, 220, 'One');
  await placeEllipse(page, 560, 240, 'Two');
  await placeEllipse(page, 320, 440, 'Three');
  await placeEllipse(page, 590, 420, 'Four');
  await page.keyboard.press('ControlOrMeta+a');
  await expect(grip(page)).toBeVisible();
}

/** Where objects begin on one axis, each place once. */
async function startsOf(page: Page, axis: 'x' | 'y'): Promise<number[]> {
  const boxes = await everything(page).evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().toJSON() as { x: number; y: number }),
  );
  return [...new Set(boxes.map((box) => Math.round(box[axis])))].sort((a, b) => a - b);
}

/** Takes the handle and moves it that far, without letting go. */
async function pull(page: Page, by: number): Promise<void> {
  const { x, y } = await centerOf(grip(page));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y, { steps: 4 });
  await page.mouse.move(x + by, y, { steps: 4 });
}

test.describe('the handle for a grid', () => {
  test('ZFL-08 AK7: with a click should put two untidy rows in order, and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Tidy'));
    await selectUntidyShapes(page);
    const before = await startsOf(page, 'x');
    await expectAccessible(page);

    await grip(page).click();

    await expect.poll(() => startsOf(page, 'x')).toHaveLength(2);
    await expect.poll(() => startsOf(page, 'y')).toHaveLength(2);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => startsOf(page, 'x')).toEqual(before);
  });

  for (const [where, distance] of [
    ['within the window', 400],
    // Firefox then reports neither where the pointer is nor that it is let go.
    ['out of the window', 600],
  ] as const) {
    test(`ZFL-08 AK7: with a pull to the side ${where} should line up different sizes in one row`, async ({
      signIn,
      baseURL,
    }) => {
      const mira = await signIn('mira');
      const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'One row'));
      await writeNotes(page, 'Note');
      await placeEllipse(page, 250, 200, 'One');
      await placeEllipse(page, 300, 480, 'Two');
      await page.keyboard.press('ControlOrMeta+a');

      await pull(page, distance);
      await page.mouse.up();

      await expect.poll(() => startsOf(page, 'y')).toHaveLength(1);
      await expect.poll(() => startsOf(page, 'x')).toHaveLength(3);
    });
  }

  test('ZFL-08 AK7: with Escape during a pull should leave everything where it was', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Never mind'));
    await selectUntidyShapes(page);
    const before = await startsOf(page, 'x');

    await pull(page, -400);
    await expect.poll(() => startsOf(page, 'x')).toHaveLength(1);
    await page.keyboard.press('Escape');
    await page.mouse.up();

    await expect.poll(() => startsOf(page, 'x')).toEqual(before);
  });

  test('ZFL-08 AK7, BAR-03: with the keyboard alone should choose the columns and save them', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'With keys'));
    await selectUntidyShapes(page);
    const bar = page.getByRole('toolbar', { name: 'Selected objects' });
    await bar.getByRole('button', { name: 'More', exact: true }).focus();

    await page.keyboard.press('Tab');
    await expect(grip(page)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByText('1 column', { exact: true })).toBeAttached();
    await page.keyboard.press('Enter');

    await expect.poll(() => startsOf(page, 'x')).toHaveLength(1);
    await expect.poll(() => startsOf(page, 'y')).toHaveLength(4);
  });

  test('ZFL-08 AK7: with a single object or none free beside it should offer no handle', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Alone'));
    await writeNotes(page, 'Free');
    await placeEllipse(page, 250, 200, 'Fixed');
    await expect(grip(page)).toHaveCount(0);

    const bar = page.getByRole('toolbar', { name: 'Selected objects' });
    await bar.getByRole('button', { name: 'Lock' }).click();
    await page.keyboard.press('ControlOrMeta+a');

    // Alone it could only be unlocked.
    await expect(bar.getByRole('button', { name: 'Lock', exact: true })).toBeVisible();
    await expect(grip(page)).toHaveCount(0);
  });
});
