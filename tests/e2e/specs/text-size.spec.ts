import { expect, type Locator, type Page } from '@playwright/test';
import { objectsIn } from '../answers.ts';
import { objectOn, openBoardPage, settledCenterOf } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { bar, mod } from '../support/shapes.ts';

const written = (page: Page): Locator => objectOn(page, 'Text: One line of text');

async function writeText(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Text: ${text}`)).toBeVisible();
}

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

test('OBJ-02: with a corner dragged should save and show a whole text size, for one text and for two', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Whole sizes');
  const page = await openBoardPage(mira, board);
  const sizes = async (): Promise<unknown[]> => {
    const saved = await objectsIn(await mira.request.get(`/api/boards/${board}/document`));
    return saved.map(({ props }) => props['fontSize']);
  };
  const dragCorner = async (x: number, y: number): Promise<void> => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 71, y + 37, { steps: 7 });
    await page.mouse.up();
  };
  await writeText(page, 400, 250, 'One line of text');
  const alone = await boxOf(page);
  await expect.poll(async () => (await sizes()).length).toBe(1);
  const [start] = await sizes();

  await dragCorner(alone.x + alone.width, alone.y + alone.height);

  await expect.poll(async () => Number((await sizes())[0])).toBeGreaterThan(Number(start));
  const [single] = await sizes();
  expect(Number.isInteger(single)).toBe(true);
  await expect(
    bar(page).getByRole('button', { name: `Text size: ${String(single)}` }),
  ).toBeVisible();

  await writeText(page, 400, 450, 'Another');
  await expect.poll(async () => (await sizes()).length).toBe(2);
  const before = (await sizes()).map(Number);
  await page.keyboard.press(`${mod}+a`);
  const first = await boxOf(page);
  const second = await objectOn(page, 'Text: Another').boundingBox();
  if (second === null) throw new Error('The second text is not visible');
  await dragCorner(
    Math.max(first.x + first.width, second.x + second.width),
    second.y + second.height,
  );

  await expect
    .poll(async () => (await sizes()).every((size, index) => Number(size) > (before[index] ?? 0)))
    .toBe(true);
  expect((await sizes()).every(Number.isInteger)).toBe(true);
});
