import { expect, type Locator, type Page } from '@playwright/test';
import { selectOption } from '../fixtures.ts';

export const list = (page: Page): Locator => page.getByRole('complementary', { name: 'List' });

export const entry = (page: Page, name: string | RegExp): Locator =>
  list(page).locator('[data-entry]').filter({ hasText: name });

export const actions = (page: Page, object: string): Locator =>
  list(page).getByRole('toolbar', { name: `Actions for ${object}` });

export const section = (page: Page, title: string): Locator =>
  list(page)
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: title }) });

export const field = (page: Page): Locator => list(page).getByRole('textbox');

/** The list is loaded only now, and then takes the focus. */
export async function openList(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
  await expect(list(page).locator('[data-entry]:focus')).toHaveCount(1);
}

/** Which entry has the focus, by its words. */
export const focused = (page: Page): Promise<string> =>
  page.evaluate(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement.innerText : '',
  );

/** Moves the selected note with the actions of the list. */
export async function moveInto(page: Page, frame: string): Promise<void> {
  await list(page).getByRole('button', { name: 'Move to …' }).click();
  await page.getByRole('radio', { name: 'Into a frame' }).click();
  await selectOption(page, 'Frame', frame);
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click();
}
