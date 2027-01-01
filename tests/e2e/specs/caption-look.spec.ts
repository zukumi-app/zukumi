import { expect } from '@playwright/test';
import { openWithUsualTools } from '../board-page.ts';
import { createBoard, test } from '../real-server.ts';
import { LEVEL, connectEllipses, connector, looksOn, writeAt } from '../support/captions.ts';
import { bar } from '../support/connectors.ts';

test('OBJ-04 AK21: with one of two texts chosen should give it a look of its own until it follows the line again', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Own look');
  const page = await openWithUsualTools(mira, board, 'advanced');
  await connectEllipses(page);
  await writeAt(page, 382, 'Yes');
  await writeAt(page, 658, 'No');
  const inBar = (name: string) => bar(page).getByRole('button', { name });
  const choice = (name: string) =>
    page.getByRole('dialog').getByRole('button', { name, exact: true });
  const color = async (name: string) => {
    await inBar('Text style').click();
    await choice(name).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  const looks = () => looksOn(page, board);

  // A text is still chosen once it is written, and another one can follow.
  await expect(inBar('Add text')).toBeVisible();
  await page.mouse.click(382, LEVEL);
  await expect(inBar('Same as the line')).toBeDisabled();
  await expect(inBar('Text on the line')).toHaveCount(0);
  await expect(inBar('Delete')).toHaveCount(0);
  await color('Brick');
  await inBar('Text size').click();
  await choice('32').click();
  await inBar('Direction').click();
  await choice('Along the line').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const own = { color: 'brick', fontSize: 32, textDirection: 'along' };
  await expect.poll(looks).toEqual({ Yes: own, No: {} });

  // On the line itself, away from both texts.
  await page.mouse.click(520, LEVEL);
  await expect(inBar('Text on the line')).toBeVisible();
  await color('Blue');
  await expect.poll(looks).toEqual({ Yes: own, No: { color: 'blue' } });
  await page.reload();
  await expect(connector(page, 'Yes, No')).toBeVisible();

  // The board shows another part of itself now.
  const box = await connector(page, 'Yes, No').boundingBox();
  if (box === null) throw new Error('The connector is not visible');
  await page.mouse.click(box.x + 0.2 * box.width, box.y + box.height / 2);
  await inBar('Same as the line').click();
  await expect.poll(looks).toEqual({ Yes: { color: 'blue' }, No: { color: 'blue' } });
  await expect(inBar('Same as the line')).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(looks).toEqual({ Yes: own, No: { color: 'blue' } });
});

test('OBJ-04 AK21: with a direction chosen by key should close its window and keep the text and the button', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const board = await createBoard(mira, baseURL, 'Direction by key');
  const page = await openWithUsualTools(mira, board, 'advanced');
  await connectEllipses(page);
  await writeAt(page, 382, 'Yes');
  const direction = bar(page).getByRole('button', { name: 'Direction' });
  const choice = (name: string) =>
    page.getByRole('dialog').getByRole('button', { name, exact: true });
  await direction.focus();
  await page.keyboard.press('Enter');
  await expect(choice('Level')).toBeFocused();

  await page.keyboard.press('ArrowRight');
  await expect(choice('Along the line')).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(direction).toBeFocused();
  await expect(bar(page).getByRole('button', { name: 'Same as the line' })).toBeEnabled();
  await expect.poll(() => looksOn(page, board)).toEqual({ Yes: { textDirection: 'along' } });
});
