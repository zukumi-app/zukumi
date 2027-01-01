import { expect, type Locator, type Page } from '@playwright/test';
import {
  clickObject,
  objectOn,
  openBoardPage,
  settledCenterOf,
  showUnitsAsPixels,
  writeNotes,
} from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { needsServer } from '../stack.ts';

interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function placeOf(object: Locator): Promise<Place> {
  await settledCenterOf(object);
  const box = await object.boundingBox();
  if (box === null) throw new Error('The object is not visible');
  const [x, y] = [Math.round(box.x), Math.round(box.y)];
  return { x, y, width: Math.round(box.width), height: Math.round(box.height) };
}

/** Drags the middle of the right side and lets go. */
async function pullRightSide(page: Page, { x, y, width, height }: Place, by: number) {
  await page.mouse.move(x + width, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width + by, y + height / 2, { steps: 6 });
  await page.mouse.up();
}

if (needsServer) {
  test('NOT-03 AK4: with a side of a note dragged should make it wide, and one undo should bring the square one back', async ({
    signIn,
    baseURL,
  }) => {
    const mira = await signIn('mira');
    const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Formats'));
    await writeNotes(page, 'One');
    const note = objectOn(page, 'Note, Straw: One');
    await showUnitsAsPixels(page);
    await clickObject(page, 'Note, Straw: One');
    const before = await placeOf(note);

    await pullRightSide(page, before, 100);
    await expect.poll(() => placeOf(note)).toEqual({ ...before, width: 340 });
    await page.keyboard.press('ControlOrMeta+z');

    await expect.poll(() => placeOf(note)).toEqual({ ...before, width: 200 });
  });

  test('NOT-09 AK5: with a side of a pad dragged should make it wide, also for others', async ({
    signIn,
    baseURL,
  }) => {
    const [mira, jonas] = [await signIn('mira'), await signIn('jonas')];
    const board = await createBoard(mira, baseURL, 'Wide pad', jonas);
    const page = await openBoardPage(mira, board);
    await writeNotes(page, 'One');
    await page.getByRole('button', { name: 'Insert more' }).click();
    await page.getByRole('button', { name: 'Note pad' }).click();
    const pad = objectOn(page, /^Note pad/);
    await expect(pad).toHaveCount(1);
    await showUnitsAsPixels(page);
    const before = await placeOf(pad);
    const other = objectOn(await openBoardPage(jonas, board), /^Note pad/);
    const isWide = async (): Promise<boolean> => {
      const { width, height } = await placeOf(other);
      return width > height * 1.3;
    };
    expect(await isWide()).toBe(false);

    await pullRightSide(page, before, 100);

    await expect.poll(() => placeOf(pad)).toEqual({ ...before, width: 340 });
    await expect.poll(isWide).toBe(true);
  });
}
