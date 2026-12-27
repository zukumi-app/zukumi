import { expect, type Page } from '@playwright/test';
import { clickObject, objectOn, openBoardPage, writeNotes } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const [first, second] = ['Note, Straw: One', 'Note, Straw: Two'];

async function leftOf(page: Page, name: string): Promise<number> {
  return (await objectOn(page, name).boundingBox())?.x ?? NaN;
}

/** Between both notes, above their middle. */
async function gapOf(page: Page): Promise<{ x: number; y: number }> {
  const [left, right] = await Promise.all([
    objectOn(page, first).boundingBox(),
    objectOn(page, second).boundingBox(),
  ]);
  if (left === null || right === null) throw new Error('A note is not visible');
  return { x: (left.x + left.width + right.x) / 2, y: left.y + 20 };
}

/** Finds the tool under "Insert more", where people look for it. */
async function chooseTool(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Insert more' }).click();
  await page.getByRole('searchbox', { name: 'Search' }).fill('gap');
  await page.getByRole('button', { name: 'Make room', exact: true }).click();
}

test.describe('making room', () => {
  test('ZFL-14 AK5, AK7: with the tool found under "More" should say how it works', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Found'));
    await writeNotes(page, 'One', 'Two');

    await chooseTool(page);

    await expect(page.getByText('Drag in the direction where you want room.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Insert more' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expectAccessible(page);
  });

  test('ZFL-14 AK5: with R held should show the line at the pointer until it is let go', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Line'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Escape');
    const { x, y } = await gapOf(page);
    await page.mouse.move(x, y);
    // Far from the pointer, where only a line from edge to edge arrives.
    const clip = { x: x - 5, y: y + 230, width: 10, height: 40 };
    const before = await page.screenshot({ clip });
    const isAsBefore = async (): Promise<boolean> => before.equals(await page.screenshot({ clip }));

    await page.keyboard.down('r');

    await expect.poll(isAsBefore).toBe(false);
    await page.keyboard.up('r');
    await expect.poll(isAsBefore).toBe(true);
  });

  test('ZFL-14 AK4, AK6: with a click between two notes should make room for a third, and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Click'));
    await writeNotes(page, 'One', 'Two');
    await chooseTool(page);
    const { x, y } = await gapOf(page);
    const [firstLeft, secondLeft] = [await leftOf(page, first), await leftOf(page, second)];

    await page.mouse.click(x, y);

    // A note is 200 wide, and 20 lie between two of them.
    await expect.poll(async () => (await leftOf(page, second)) - secondLeft).toBeCloseTo(220, 0);
    expect(await leftOf(page, first)).toBeCloseTo(firstLeft, 0);
    await expect(page.getByText('Drag in the direction where you want room.')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => leftOf(page, second)).toBeCloseTo(secondLeft, 0);
  });

  test('ZFL-14 AK8: with a click behind everything should say that nothing can move', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Nothing'));
    await writeNotes(page, 'One');
    await chooseTool(page);
    const note = await objectOn(page, first).boundingBox();
    if (note === null) throw new Error('The note is not visible');

    await page.mouse.click(note.x + note.width + 60, note.y + note.height + 60);

    await expect(page.getByText('Nothing to the right of the line can move.')).toBeVisible();
    // The tool stays for another place.
    await expect(page.getByText('Drag in the direction where you want room.')).toBeVisible();
  });

  test('ZFL-14 AK8: with a drag downwards below everything should say that nothing there can move', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Nothing below'));
    await writeNotes(page, 'One');
    await chooseTool(page);
    const note = await objectOn(page, first).boundingBox();
    if (note === null) throw new Error('The note is not visible');
    const [x, y] = [note.x + note.width / 2, note.y + note.height + 30];

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 60, { steps: 4 });
    await page.mouse.up();

    await expect(page.getByText('Nothing below the line can move.')).toBeVisible();
    await expect(page.getByText('Drag in the direction where you want room.')).toBeVisible();
  });

  test('ZFL-14, BAR-03: with Enter after choosing the tool should ask for the distance', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Enter'));
    await writeNotes(page, 'One', 'Two');
    await page.getByRole('button', { name: 'Insert more' }).press('Enter');
    await page.getByRole('searchbox', { name: 'Search' }).fill('gap');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Drag in the direction where you want room.')).toBeVisible();

    await page.keyboard.press('Enter');

    await expect(page.getByRole('spinbutton', { name: 'Distance' })).toBeFocused();
  });

  test('ZFL-14 AK4: with R held and dragged should push the notes beyond, and take it back in one step', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Room'));
    await writeNotes(page, 'One', 'Two');
    await page.keyboard.press('Escape');
    const { x, y } = await gapOf(page);
    const [firstLeft, secondLeft] = [await leftOf(page, first), await leftOf(page, second)];

    await page.keyboard.down('r');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 40, y, { steps: 4 });
    await page.mouse.move(x + 120, y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('r');

    await expect.poll(async () => (await leftOf(page, second)) - secondLeft).toBeGreaterThan(110);
    expect(await leftOf(page, first)).toBeCloseTo(firstLeft, 0);
    // The key was held, so it has not chosen the rectangle.
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => leftOf(page, second)).toBeCloseTo(secondLeft, 0);
  });

  test('ZFL-14, BAR-03: with the keyboard alone should choose a distance and save it', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Distance'));
    await writeNotes(page, 'One', 'Two');
    await clickObject(page, first);
    const secondLeft = await leftOf(page, second);

    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('exact size');
    await page.keyboard.press('Enter');
    const distance = page.getByRole('spinbutton', { name: 'Distance' });
    await expect(distance).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.press('Shift+ArrowDown');
    await expect(distance).toHaveValue('140');
    await page.keyboard.press('Enter');

    await expect(distance).toHaveCount(0);
    await expect.poll(async () => (await leftOf(page, second)) - secondLeft).toBeGreaterThan(50);
  });
});
