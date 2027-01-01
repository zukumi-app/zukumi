import type { Page } from '@playwright/test';

/** Opens or closes a part of the view from the menu behind the zoom. */
export async function toggleInView(page: Page, part: 'Overview map' | 'Frames'): Promise<void> {
  await page
    .getByRole('toolbar', { name: 'View', exact: true })
    .getByRole('button', { name: /more options$/ })
    .click();
  await page.getByRole('menuitemcheckbox', { name: part }).click();
}
