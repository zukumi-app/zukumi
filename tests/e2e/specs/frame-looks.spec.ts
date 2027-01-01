import { expect, type Locator, type Page } from '@playwright/test';
import { drawFrame, leaveFirstNote, objectOn, openWithUsualTools } from '../board-page.ts';
import { expectAccessible } from '../fixtures.ts';
import { createBoard, test } from '../real-server.ts';

const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

async function openLooks(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'Corners and edge' }).click();
  await expect(page.getByRole('group', { name: 'Edge' })).toBeVisible();
}

const choice = (page: Page, group: string, name: string): Locator =>
  page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });

test('OBJ-05: with corners and an edge chosen for a frame should keep them after a reload and undo them one by one', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(mira, await createBoard(mira, baseURL, 'Frames'), 'expert');
  await leaveFirstNote(page);
  await drawFrame(page, { x: 500, y: 300, title: 'Workshop' }, { width: 400, height: 240 });
  await openLooks(page);
  await expect(choice(page, 'Corners', 'Slightly rounded')).toHaveAttribute('aria-pressed', 'true');
  await expect(choice(page, 'Edge', 'Solid')).toHaveAttribute('aria-pressed', 'true');

  await choice(page, 'Corners', 'Very rounded').click();
  await choice(page, 'Edge', 'Torn').click();

  await expect(choice(page, 'Edge', 'Torn')).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await openLooks(page);
  await expect(choice(page, 'Edge', 'Solid')).toHaveAttribute('aria-pressed', 'true');
  await expect(choice(page, 'Corners', 'Very rounded')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('banner').getByText('Saved', { exact: true }).first()).toBeAttached();
  await page.reload();
  await objectOn(page, 'Frame: Workshop').focus();
  // Opens the title, and closing it leaves the frame selected.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await openLooks(page);
  await expect(choice(page, 'Corners', 'Very rounded')).toHaveAttribute('aria-pressed', 'true');
});

test('OBJ-05: with one side chosen by its arrow keys should give only that side another edge', async ({
  signIn,
  baseURL,
}) => {
  const mira = await signIn('mira');
  const page = await openWithUsualTools(
    mira,
    await createBoard(mira, baseURL, 'Receipts'),
    'expert',
  );
  await leaveFirstNote(page);
  await drawFrame(page, { x: 500, y: 300, title: 'Receipt' }, { width: 400, height: 240 });
  await openLooks(page);
  const side = (name: string): Locator =>
    page.getByRole('group', { name: 'Applies to' }).getByRole('radio', { name, exact: true });
  await expect(side('All sides')).toBeChecked();
  // Too high for the room above its button, so it opens below it, with nothing cut off.
  const button = await bar(page).getByRole('button', { name: 'Corners and edge' }).boundingBox();
  const panel = page.getByRole('dialog').filter({ has: page.getByRole('group', { name: 'Edge' }) });
  await expect
    .poll(async () => (await panel.boundingBox())?.y)
    .toBeGreaterThan((button?.y ?? Infinity) + (button?.height ?? 0));
  const hidden = panel
    .locator('.overflow-y-auto')
    .evaluate((part) => part.scrollHeight - part.clientHeight);
  expect(await hidden).toBe(0);

  await side('All sides').focus();
  for (const name of ['Top', 'Right', 'Bottom']) {
    await page.keyboard.press('ArrowDown');
    await expect(side(name)).toBeChecked();
  }
  await choice(page, 'Edge', 'Zigzag').click();

  await expect(choice(page, 'Edge', 'Zigzag')).toHaveAttribute('aria-pressed', 'true');
  await expectAccessible(page);
  await side('Top').click();
  await expect(choice(page, 'Edge', 'Solid')).toHaveAttribute('aria-pressed', 'true');
  await choice(page, 'Corners', 'Very rounded').click();
  await side('Bottom').click();
  await expect(choice(page, 'Corners', 'Square')).toHaveAttribute('aria-pressed', 'true');
  await expect(choice(page, 'Edge', 'Zigzag')).toHaveAttribute('aria-pressed', 'true');
});
