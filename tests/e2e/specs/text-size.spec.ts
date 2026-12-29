import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, openBoardPage, settledCenterOf } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';

const written = (page: Page): Locator => objectOn(page, 'Text: One line of text');

async function boxOf(page: Page) {
  await settledCenterOf(written(page));
  const box = await written(page).boundingBox();
  if (box === null) throw new Error('The text is not visible');
  return box;
}

test('OBJ-02: with a corner dragged should enlarge the letters, and one undo should bring them back', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openBoardPage(mira, await createBoard(mira, baseURL, 'Letters'));
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.mouse.click(500, 350);
  await page.keyboard.type('One line of text');
  await page.keyboard.press('Escape');
  const before = await boxOf(page);
  const corner = [before.x + before.width, before.y + before.height] as const;

  await page.mouse.move(...corner);
  await page.mouse.down();
  await page.mouse.move(corner[0] + before.width, corner[1] + before.height, { steps: 5 });
  await page.mouse.up();

  // Another line would make it higher in relation to its width.
  await expect
    .poll(async () => Math.round((await written(page).boundingBox())?.width ?? 0))
    .toBeGreaterThan(before.width * 1.8);
  const after = await boxOf(page);
  expect(after.width / after.height).toBeCloseTo(before.width / before.height, 0);

  const side = [after.x + after.width, after.y + after.height / 2] as const;
  await page.mouse.move(...side);
  await expect(page.locator('[data-area=canvas] [role=application]')).toHaveCSS(
    'cursor',
    'ew-resize',
  );

  await page.keyboard.press('ControlOrMeta+z');

  await expect
    .poll(async () => Math.round((await written(page).boundingBox())?.width ?? 0))
    .toBe(Math.round(before.width));
});
