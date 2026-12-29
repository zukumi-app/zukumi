import { expect, type Locator, type Page } from '@playwright/test';
import { objectOn, writingField } from '../board-page.ts';

export const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

export const allShapes = (page: Page): Locator => page.getByRole('group', { name: 'All shapes' });

export const bar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Selected objects' });

export interface Place {
  readonly x: number;
  readonly y: number;
}

export async function sizeOf(object: Locator): Promise<{ width: number; height: number }> {
  const box = await object.boundingBox();
  if (box === null) throw new Error('The object is not visible');
  return { width: Math.round(box.width), height: Math.round(box.height) };
}

/** Draws an ellipse of 180 by 120 with text around a place on the canvas and leaves it selected. */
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
