import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, showUnitsAsPixels, writeNotes, writingField } from '../board-page.ts';

export const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });
export const connector = (page: Page): Locator => objectOn(page, /^Connector/);

export async function placeEllipse(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.keyboard.press('o');
  await page.mouse.move(x - 90, y - 60);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(writingField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(objectOn(page, `Ellipse: ${text}`)).toBeVisible();
}

/** Two ellipses on one level, 180 wide, with a selected connector from 290 to 350 between them. */
export async function connectEllipses(page: Page): Promise<void> {
  await writeNotes(page, 'One');
  await showUnitsAsPixels(page);
  await placeEllipse(page, 200, 300, 'First');
  await placeEllipse(page, 440, 300, 'Second');
  await page.keyboard.press('l');
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(440, 300, { steps: 8 });
  await page.mouse.up();
  await expect(connector(page)).toHaveCount(1);
  await expect.poll(() => heightOf(page)).toBeLessThan(4);
}

/** Between both ends of the connector. */
export async function heightOf(page: Page): Promise<number> {
  return (await connector(page).boundingBox())?.height ?? NaN;
}
